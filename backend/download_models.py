"""Download the two local models once (needs internet only for this step).

Usage: python backend/download_models.py

Jalur A: sherpa onnx streaming zipformer en 2023-06-26, only the files jalur_a.py
loads (plus two test wavs), into models/ (git ignored).
Jalur B: facebook/wav2vec2-lv-60-espeak-cv-ft into the Hugging Face cache.
After this, the app runs offline.
"""
from __future__ import annotations

from huggingface_hub import hf_hub_download, snapshot_download

from jalur_a import FILES, MODEL_DIR
from jalur_b import MODEL as PHONEME_MODEL

ZIPFORMER_REPO = "csukuangfj/sherpa-onnx-streaming-zipformer-en-2023-06-26"
EXTRA = ["test_wavs/0.wav", "test_wavs/1.wav", "test_wavs/trans.txt"]


def main() -> None:
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    for name in list(FILES.values()) + EXTRA:
        path = hf_hub_download(ZIPFORMER_REPO, name, local_dir=MODEL_DIR)
        print("Jalur A:", path)
    path = snapshot_download(PHONEME_MODEL, allow_patterns=["*.json", "*.txt", "pytorch_model.bin"])
    print("Jalur B:", path)


if __name__ == "__main__":
    main()
