"""Jalur B: phonemes from the whole utterance with wav2vec2 CTC (no LM, no biasing).

The model runs in a separate worker process and is loaded once by the pool
initializer, so a slow forward pass never blocks the WebSocket loop. Input is
the full utterance after the endpoint. Output is a list of phoneme tokens in the
model alphabet (espeak IPA), the same alphabet as the targets from phonemizer.
"""
from __future__ import annotations

import asyncio
import json
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

MODEL = "facebook/wav2vec2-lv-60-espeak-cv-ft"
SAMPLE_RATE = 16000

_processor = None
_model = None
_skip_ids: set[int] = set()
_blocked = None  # bool tensor over the vocab, True = never pick (English only decode)
ENGLISH_PHONES = Path(__file__).with_name("english_phones.json")


def _init_worker(model_name: str, int8: bool = True, english_only: bool = False) -> None:
    """Runs once inside the worker process."""
    global _processor, _model, _skip_ids, _blocked
    import os

    # The app runs offline: use the downloaded files only. Without this, transformers
    # starts a background download of a safetensors copy (about 1.26 GB) of the same model.
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    import torch
    from transformers import Wav2Vec2ForCTC, Wav2Vec2Processor

    torch.set_num_threads(max(1, torch.get_num_threads()))
    _processor = Wav2Vec2Processor.from_pretrained(model_name)
    _model = Wav2Vec2ForCTC.from_pretrained(model_name).eval()
    if int8:
        # Dynamic int8 on Linear layers: faster on CPU. A local native check (60 CMU ARCTIC
        # sentences, one speaker) showed the focus sounds heard the same as fp32. NB01
        # compares fp32 and int8 on our clips; switch back with `server.py --fp32` if needed.
        _model = torch.ao.quantization.quantize_dynamic(_model, {torch.nn.Linear}, dtype=torch.qint8)
    _skip_ids = skip_ids(_processor.tokenizer)
    _blocked = blocked_mask(_processor.tokenizer, _skip_ids, _model.config.vocab_size) if english_only else None


def blocked_mask(tok, skip: set[int], size: int):
    """EXPERIMENT (off by default): block every token that is not an English phoneme
    (english_phones.json) and not blank or special. Restricts the alphabet to English
    phonemes; it says nothing about the target word, so it is not target biasing."""
    import torch

    allowed = set(json.loads(ENGLISH_PHONES.read_text(encoding="utf-8"))["phones"])
    vocab = tok.get_vocab()
    blocked = torch.ones(size, dtype=torch.bool)
    for token, i in vocab.items():
        if i < size and (token in allowed or i in skip):
            blocked[i] = False
    return blocked


def skip_ids(tok) -> set[int]:
    """Blank (pad), special tokens and word delimiters: never a phoneme."""
    ids = {i for i in (tok.pad_token_id, tok.unk_token_id, tok.bos_token_id,
                       tok.eos_token_id) if i is not None}
    vocab = tok.get_vocab()
    delim = getattr(tok, "word_delimiter_token", None)
    if delim and delim in vocab:
        ids.add(vocab[delim])
    if " " in vocab:
        ids.add(vocab[" "])
    return ids


def decode(tok, frame_ids: list[int], skip: set[int]) -> list[str]:
    """Greedy CTC ids per frame to phoneme tokens. The app and NB01 both use this."""
    ids = ctc_collapse(frame_ids, skip)
    return [p for p in tok.convert_ids_to_tokens(ids) if p.strip()]


def ctc_collapse(ids: list[int], skip: set[int]) -> list[int]:
    """Greedy CTC: merge repeated ids, then drop blank and special ids."""
    out: list[int] = []
    prev = None
    for i in ids:
        if i != prev and i not in skip:
            out.append(i)
        prev = i
    return out


def _recognize(audio: np.ndarray) -> tuple[list[str], float]:
    """Runs inside the worker. Returns phonemes and inference seconds."""
    import torch

    inputs = _processor(audio, sampling_rate=SAMPLE_RATE, return_tensors="pt")
    t0 = time.perf_counter()
    with torch.inference_mode():
        logits = _model(inputs.input_values).logits[0]
    if _blocked is not None:
        logits = logits.masked_fill(_blocked, float("-inf"))
    phones = decode(_processor.tokenizer, logits.argmax(dim=-1).tolist(), _skip_ids)
    return phones, time.perf_counter() - t0


def _ping() -> bool:
    return _model is not None


class PhonemeRecognizer:
    """Owns one worker process with the model loaded."""

    def __init__(self, model_name: str = MODEL, int8: bool = True, english_only: bool = False) -> None:
        self.int8 = int8
        self.english_only = english_only
        self._pool = ProcessPoolExecutor(max_workers=1, initializer=_init_worker,
                                         initargs=(model_name, int8, english_only))

    def warm_up(self) -> None:
        """Blocks until the worker loaded the model, and runs one silent pass."""
        self._pool.submit(_ping).result()
        self._pool.submit(_recognize, np.zeros(SAMPLE_RATE // 2, np.float32)).result()

    async def recognize(self, audio: np.ndarray) -> tuple[list[str], float]:
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(self._pool, _recognize, audio.astype(np.float32))

    def close(self) -> None:
        self._pool.shutdown(cancel_futures=True)


def _cli(paths: list[str]) -> None:
    """python jalur_b.py file.wav ...  prints heard phonemes and inference time.
    Files named <speaker>_<word>_<rep>.wav also get target phonemes and PER."""
    import sys
    from pathlib import Path

    import soundfile as sf

    import per
    import targets

    t = time.perf_counter()
    rec = PhonemeRecognizer()
    rec.warm_up()
    print(f"load and warm up {time.perf_counter() - t:.1f} s")

    async def run() -> None:
        for p in paths:
            audio, sr = sf.read(p, dtype="float32")
            if audio.ndim > 1:
                audio = audio.mean(axis=1)
            if sr != SAMPLE_RATE:
                sys.exit(f"{p}: need {SAMPLE_RATE} Hz, got {sr}")
            heard, infer = await rec.recognize(audio)
            line = f"{Path(p).name}: {len(audio) / sr:.2f} s audio, infer {infer:.3f} s, heard {' '.join(heard)}"
            parts = Path(p).stem.split("_")
            if len(parts) == 3:
                ref, _ = targets.target_ipa(parts[1])
                line += f" | target {' '.join(ref)} | PER {per.per(ref, heard)['per']:.2f}"
            print(line)

    try:
        asyncio.run(run())
    finally:
        rec.close()


if __name__ == "__main__":
    import sys

    _cli(sys.argv[1:])
