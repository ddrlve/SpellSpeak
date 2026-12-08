"""Download the two local models once (needs internet only for this step).

Usage: python backend/download_models.py

Jalur A: sherpa onnx streaming zipformer en 2023-06-26, only the files jalur_a.py
loads (plus two test wavs), into models/ (git ignored).
Web game: the Kroko streaming zipformer the browser uses (web/src/asr/models.ts),
into models/ too, so `npm run dev` and `npm run check:asr` work offline.
Jalur B: facebook/wav2vec2-lv-60-espeak-cv-ft into the Hugging Face cache.
After this, the app runs offline.
"""
from __future__ import annotations

from huggingface_hub import hf_hub_download, snapshot_download

from jalur_a import FILES, MODEL_DIR
from jalur_b import MODEL as PHONEME_MODEL

ZIPFORMER_REPO = "csukuangfj/sherpa-onnx-streaming-zipformer-en-2023-06-26"
EXTRA = ["test_wavs/0.wav", "test_wavs/1.wav", "test_wavs/trans.txt"]
WEB_REPO = "csukuangfj/sherpa-onnx-streaming-zipformer-en-kroko-2025-08-06"
WEB_REVISION = "572aaf4e2e0c603c3fc2a574d096e755a178faa1"
WEB_FILES = ["encoder.onnx", "decoder.onnx", "joiner.onnx", "tokens.txt"]


def main() -> None:
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    for name in list(FILES.values()) + EXTRA:
        path = hf_hub_download(ZIPFORMER_REPO, name, local_dir=MODEL_DIR)
        print("Jalur A:", path)
    web_dir = MODEL_DIR.parent / WEB_REPO.split("/")[1]
    for name in WEB_FILES:
        path = hf_hub_download(WEB_REPO, name, revision=WEB_REVISION, local_dir=web_dir)
        print("Web game:", path)
    path = snapshot_download(PHONEME_MODEL, allow_patterns=["*.json", "*.txt", "pytorch_model.bin"])
    print("Jalur B:", path)


if __name__ == "__main__":
    main()
