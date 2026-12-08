"""Writes the transcripts in tools/fixtures/reference.json with the Python
sherpa-onnx pipeline, for `npm run check:asr` to compare the browser port to.

Usage (from the repo root, model files in models/<name>/):
    pip install sherpa-onnx numpy
    python web/tools/make_reference.py

Model name, files and tail must match web/src/asr/models.ts. Keeps the fbank
fields of the file as they are.
"""
from __future__ import annotations

import json
import wave
from pathlib import Path

import numpy as np
import sherpa_onnx

ROOT = Path(__file__).resolve().parents[2]
FIXTURE = ROOT / "web/tools/fixtures/reference.json"
MODEL = "sherpa-onnx-streaming-zipformer-en-kroko-2025-08-06"
TAIL_SECONDS = 1.0
SR = 16000


def read(path: Path) -> np.ndarray:
    with wave.open(str(path)) as w:
        assert w.getframerate() == SR and w.getnchannels() == 1
        return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768


def main() -> None:
    d = ROOT / "models" / MODEL
    rec = sherpa_onnx.OnlineRecognizer.from_transducer(
        tokens=str(d / "tokens.txt"),
        encoder=str(d / "encoder.onnx"),
        decoder=str(d / "decoder.onnx"),
        joiner=str(d / "joiner.onnx"),
        num_threads=1,
        decoding_method="greedy_search",
    )
    ref = json.loads(FIXTURE.read_text())
    own = [f["path"] for f in ref["files"] if f["path"].startswith("data/")]
    # The model's own test wav is 24 kHz; our clips are 16 kHz like the game.
    paths = own
    files = []
    for p in paths:
        s = rec.create_stream()
        s.accept_waveform(SR, read(ROOT / p))
        s.accept_waveform(SR, np.zeros(int(TAIL_SECONDS * SR), np.float32))
        s.input_finished()
        while rec.is_ready(s):
            rec.decode_stream(s)
        files.append({"path": p, "text": " ".join(rec.get_result(s).lower().split())})
        print(p, "->", files[-1]["text"])
    ref["note"] = "Reference output of the Python sherpa-onnx pipeline (web/tools/make_reference.py) for checking the browser port. Not an evaluation result."
    ref["model"] = MODEL
    ref["files"] = files
    FIXTURE.write_text(json.dumps(ref, indent=1) + "\n")


if __name__ == "__main__":
    main()
