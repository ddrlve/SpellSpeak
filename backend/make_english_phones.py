"""Build english_phones.json: the phoneme tokens espeak-ng en-us uses for English,
kept only if the wav2vec2 model vocab has them.

Usage: python make_english_phones.py <text file> [<text file> ...]
Any English text works. We used CMU ARCTIC etc/txt.done.data (1132 prompts) plus words.json.
The list feeds the optional "English only" decode in jalur_b.py (an experiment, off by default).
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

from transformers import Wav2Vec2Processor

import targets
from jalur_b import MODEL

OUT = Path(__file__).with_name("english_phones.json")


def read_texts(paths: list[str]) -> list[str]:
    texts = []
    for p in paths:
        for line in Path(p).read_text(encoding="utf-8", errors="replace").splitlines():
            m = re.match(r'\(\s*\S+\s+"(.*)"\s*\)', line)  # festvox prompt format
            texts.append(m.group(1) if m else line)
    return [t for t in texts if t.strip()]


def main(paths: list[str]) -> None:
    from phonemizer import phonemize
    from phonemizer.separator import Separator

    texts = read_texts(paths) + [w["word"] for w in targets.load_words()]
    out = phonemize(texts, language="en-us", backend="espeak",
                    separator=Separator(phone=" ", word=" | ", syllable=""), strip=True, njobs=1)
    phones = {p for line in out for p in line.split() if p != "|"}
    vocab = set(Wav2Vec2Processor.from_pretrained(MODEL).tokenizer.get_vocab())
    kept = sorted(phones & vocab)
    missing = sorted(phones - vocab)
    OUT.write_text(json.dumps({
        "_note": "espeak-ng en-us phonemes found in the given texts, kept if in the model vocab. "
                 "Built by make_english_phones.py. Used only by the optional English only decode.",
        "sources": [Path(p).name for p in paths] + ["words.json"],
        "n_texts": len(texts),
        "phones": kept,
        "not_in_vocab": missing,
    }, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(kept)} phones kept, {len(missing)} not in vocab: {missing}")
    print(" ".join(kept))


if __name__ == "__main__":
    main(sys.argv[1:])
