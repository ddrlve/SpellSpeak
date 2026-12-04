"""Jalur A: streaming ASR with the sherpa onnx zipformer (display and WER only).

The model is loaded once. Each cast opens a new stream. Mic frames are fed while
the player speaks, and partial text is read after every decode step, so text
appears before the utterance ends (not record, stop, process).

Hard rule: the text from this module never reaches VAD, the endpointer, or the
score. server.py only forwards it to the client as `partial`.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

SAMPLE_RATE = 16000
MODEL_DIR = Path(__file__).resolve().parent.parent / "models" / \
    "sherpa-onnx-streaming-zipformer-en-2023-06-26"
# int8 encoder and joiner are smaller and faster on CPU; the decoder ships in fp32 only.
FILES = {
    "tokens": "tokens.txt",
    "encoder": "encoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx",
    "decoder": "decoder-epoch-99-avg-1-chunk-16-left-128.onnx",
    "joiner": "joiner-epoch-99-avg-1-chunk-16-left-128.int8.onnx",
}


def model_paths(model_dir: Path = MODEL_DIR) -> dict[str, str]:
    paths = {k: model_dir / v for k, v in FILES.items()}
    missing = [str(p) for p in paths.values() if not p.exists()]
    if missing:
        raise FileNotFoundError("Jalur A model files missing, run python backend/download_models.py: "
                                + ", ".join(missing))
    return {k: str(p) for k, p in paths.items()}


class StreamingAsr:
    """Loads the recognizer once. Call `session()` once per cast."""

    def __init__(self, model_dir: Path = MODEL_DIR, num_threads: int = 2) -> None:
        import sherpa_onnx

        self._rec = sherpa_onnx.OnlineRecognizer.from_transducer(
            **model_paths(model_dir), num_threads=num_threads,
            sample_rate=SAMPLE_RATE, feature_dim=80, decoding_method="greedy_search")

    def session(self) -> "AsrSession":
        return AsrSession(self._rec, self._rec.create_stream())


@dataclass
class AsrSession:
    rec: object
    stream: object
    text: str = field(default="")

    def feed(self, frame: np.ndarray) -> str | None:
        """Feed one float32 16 kHz frame. Returns the new text when it changed."""
        self.stream.accept_waveform(SAMPLE_RATE, frame)
        return self._decode()

    def finish(self) -> str:
        """Flush the model with trailing silence and return the final text."""
        self.stream.accept_waveform(SAMPLE_RATE, np.zeros(int(0.3 * SAMPLE_RATE), np.float32))
        self.stream.input_finished()
        self._decode()
        return self.text

    def _decode(self) -> str | None:
        while self.rec.is_ready(self.stream):
            self.rec.decode_stream(self.stream)
        text = normalize(self.rec.get_result(self.stream))
        if text != self.text:
            self.text = text
            return text
        return None


def normalize(text: str) -> str:
    """The model emits upper case BPE text. Lower case and squeeze spaces for display and WER."""
    return " ".join(text.lower().split())


def stream_file(asr: StreamingAsr, path: str, frame: int = 512) -> tuple[list[tuple[float, str]], str]:
    """Feed a 16 kHz mono WAV frame by frame, as the mic would. Returns
    (partials as (audio_seconds, text), final text). No real time sleep."""
    import soundfile as sf

    audio, sr = sf.read(path, dtype="float32")
    if audio.ndim > 1:
        audio = audio.mean(axis=1)
    if sr != SAMPLE_RATE:
        raise ValueError(f"{path}: need {SAMPLE_RATE} Hz, got {sr}")
    s = asr.session()
    partials = []
    for i in range(0, len(audio), frame):
        text = s.feed(audio[i:i + frame])
        if text is not None:
            partials.append((min(i + frame, len(audio)) / SAMPLE_RATE, text))
    return partials, s.finish()


if __name__ == "__main__":
    import sys
    import time

    t = time.perf_counter()
    model = StreamingAsr()
    print(f"load {time.perf_counter() - t:.2f} s")
    for p in sys.argv[1:]:
        t = time.perf_counter()
        parts, final = stream_file(model, p)
        took = time.perf_counter() - t
        for at, text in parts:
            print(f"  partial at {at:5.2f} s audio: {text}")
        print(f"{p}: final '{final}', processing {took:.3f} s")
