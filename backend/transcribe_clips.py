"""Write down what each clip REALLY says, so ASR WER is measured against the speech and
not against the line the speaker was asked to read.

Usage:
  python backend/transcribe_clips.py --labeler L1            # spell lines (data/own/spells)
  python backend/transcribe_clips.py --labeler L1 --words    # single words (data/own)

For each clip you hear the audio and see the asked text. Then:
  Enter        the speaker said exactly the asked text (as an English listener would write it)
  type text    what you heard instead, as English words (e.g. "fire burn the bees").
               Write the word you heard, even if it is a mispronunciation of the asked word:
               "very" for a /v/ said in "ferry", "men" for "man". Unclear word: write ?
  r            replay        s  skip        q  quit and continue later
Blind: no model output is shown. Answers go to <set>/transcripts/<labeler>.csv, one row per
clip, so the session can be stopped and continued. Use an anonymous labeler id, no names.
"""
from __future__ import annotations

import argparse
import csv
import random
import re
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "own"
FIELDS = ["file", "asked", "said", "same", "labeler", "ts"]


def normalize(text: str) -> str:
    """Lowercase words, punctuation dropped, apostrophes kept: the form WER is computed on."""
    return " ".join(re.sub(r"[^a-z0-9'? ]", " ", text.lower()).split())


def answer_to_said(answer: str, asked: str) -> str:
    """Empty answer means the asked text was said as written."""
    return normalize(asked) if answer.strip() == "" else normalize(answer)


def done_files(path: Path) -> set[str]:
    if not path.exists():
        return set()
    with path.open(encoding="utf-8") as f:
        return {r["file"] for r in csv.DictReader(f)}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--labeler", required=True, help="anonymous id, for example L1")
    ap.add_argument("--words", action="store_true", help="transcribe the single word clips instead of spell lines")
    ap.add_argument("--data", type=Path, default=DATA)
    ap.add_argument("--seed", type=int, default=0)
    args = ap.parse_args()
    if not re.fullmatch(r"L\d+", args.labeler):
        raise SystemExit("Use an anonymous labeler id like L1, never a name.")

    import sounddevice as sd
    import soundfile as sf

    base = args.data if args.words else args.data / "spells"
    with (base / "metadata.csv").open(encoding="utf-8") as f:
        clips = list(csv.DictReader(f))
    random.Random(args.seed).shuffle(clips)
    out = base / "transcripts" / f"{args.labeler}.csv"
    out.parent.mkdir(parents=True, exist_ok=True)
    seen = done_files(out)
    todo = [c for c in clips if c["file"] not in seen]
    print(f"{len(seen)} already done, {len(todo)} to go.\n")

    new = not out.exists()
    with out.open("a", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        if new:
            w.writeheader()
        for k, c in enumerate(todo, 1):
            asked = c.get("text") or c["word"]
            audio, sr = sf.read(base / c["file"], dtype="float32")
            print(f"[{k}/{len(todo)}] asked: {asked}")
            while True:
                sd.play(audio, sr)
                sd.wait()
                ans = input("  Enter = said as asked, or type what you heard (r replay, s skip, q quit): ")
                if ans.strip().lower() == "r":
                    continue
                break
            key = ans.strip().lower()
            if key == "q":
                break
            if key == "s":
                continue
            said = answer_to_said(ans, asked)
            w.writerow({"file": c["file"], "asked": normalize(asked), "said": said,
                        "same": said == normalize(asked), "labeler": args.labeler,
                        "ts": datetime.now().isoformat(timespec="seconds")})
            f.flush()
    print(f"saved to {out}")


if __name__ == "__main__":
    main()
