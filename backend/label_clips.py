"""Human labels for the trust test: is the trained sound of each clip pronounced right?

Usage: python backend/label_clips.py --labeler L1
The labeler hears each clip and answers for the FOCUS sound only (for example /ð/ in "this").
Blind: the model output is never shown. Answers are appended to data/own/labels/<labeler>.csv,
so you can stop with q and continue later. Use an anonymous labeler id (L1, L2), no names.
Then run: python backend/trust_eval.py
"""
from __future__ import annotations

import argparse
import csv
import random
from datetime import datetime
from pathlib import Path

import soundfile as sf

import targets

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "own"
FIELDS = ["file", "word", "category", "focus", "label", "labeler", "ts"]
KEYS = {"y": "correct", "n": "wrong", "u": "unsure"}


def focus_text(word: str, words: list[dict]) -> tuple[str, str, str]:
    """(category, focus phonemes, full target) for display."""
    ipa = targets.target_ipa(word)[0]
    cat = targets.word_category(word, words)
    idx = targets.focus_indexes(cat, ipa)
    return cat, " ".join(ipa[i] for i in idx), " ".join(ipa)


def done_files(path: Path) -> set[str]:
    if not path.exists():
        return set()
    with path.open(encoding="utf-8") as f:
        return {r["file"] for r in csv.DictReader(f)}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--labeler", required=True, help="anonymous id, for example L1")
    ap.add_argument("--data", type=Path, default=DATA)
    ap.add_argument("--seed", type=int, default=0)
    args = ap.parse_args()

    import sounddevice as sd
    import speak

    with (args.data / "metadata.csv").open(encoding="utf-8") as f:
        clips = list(csv.DictReader(f))
    random.Random(args.seed).shuffle(clips)
    out = args.data / "labels" / f"{args.labeler}.csv"
    out.parent.mkdir(parents=True, exist_ok=True)
    seen = done_files(out)
    todo = [c for c in clips if c["file"] not in seen]
    words = targets.load_words()
    print(f"{len(seen)} already labeled, {len(todo)} to go. Answer for the FOCUS sound only.\n")

    new = not out.exists()
    with out.open("a", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        if new:
            w.writeheader()
        for k, c in enumerate(todo, 1):
            cat, focus, full = focus_text(c["word"], words)
            audio, sr = sf.read(args.data / c["file"], dtype="float32")
            print(f"[{k}/{len(todo)}] word: {c['word'].upper()}   target /{full}/   judge: /{focus}/")
            while True:
                sd.play(audio, sr)
                sd.wait()
                ans = input("  y = right, n = wrong, u = unsure, r = replay, e = example voice, s = skip, q = quit: ").strip().lower()
                if ans == "e":
                    speak.say(c["word"], slow=True)
                    continue
                if ans in ("r", ""):
                    continue
                break
            if ans == "q":
                break
            if ans == "s":
                continue
            if ans not in KEYS:
                print("  unknown key, clip skipped")
                continue
            w.writerow({"file": c["file"], "word": c["word"], "category": cat, "focus": focus,
                        "label": KEYS[ans], "labeler": args.labeler,
                        "ts": datetime.now().isoformat(timespec="seconds")})
            f.flush()
    print(f"saved to {out}")


if __name__ == "__main__":
    main()
