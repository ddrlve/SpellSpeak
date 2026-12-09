"""Record own dataset clips (NOT the app; record-then-process is fine here).

Usage (from the repo root or from backend/):
  python backend/record_clips.py --speaker S02                # single words, 3 reps each
  python backend/record_clips.py --speaker S02 --spells       # the 56 spell lines of the game

Word mode: each word from words.json, fixed length (--seconds), random order.
  Files: data/own/wav/<speaker>_<word>_<rep>.wav, rows in data/own/metadata.csv.
Spell mode: each incantation from web/src/game/spells.ts (14 spells x 4 levels), random
  order. Recording starts on Enter and stops on the next Enter (max --max-seconds).
  Files: data/own/spells/wav/<speaker>_<spell>_L<level>_<rep>.wav, rows in
  data/own/spells/metadata.csv. Clips that already exist are skipped, so a session can be
  stopped with q and continued later.

After every clip: Enter keeps it, r records it again, p plays it back, s skips, q quits.
Writes 16 kHz mono 16-bit WAV. Consent is required once per run. Do not put real names in
speaker ids. Every clip must come from a real person who agreed. Never generate or fake clips.
Then write down what was really said: python backend/transcribe_clips.py --labeler L1
"""
from __future__ import annotations

import argparse
import csv
import json
import random
import re
import sys
import threading
from datetime import date
from pathlib import Path

import numpy as np

SR = 16000
ROOT = Path(__file__).resolve().parent.parent
SPELLS_TS = ROOT / "web" / "src" / "game" / "spells.ts"
WORD_FIELDS = ["speaker_id", "word", "rep", "file", "device", "room", "consent", "date"]
SPELL_FIELDS = ["speaker_id", "spell_id", "level", "rep", "text", "file", "device", "room", "consent", "date"]


def load_spell_lines(path: Path = SPELLS_TS) -> list[tuple[str, int, str]]:
    """(spell_id, level 1..4, text) for every incantation in the game's spell book."""
    src = path.read_text(encoding="utf-8")
    out = []
    for m in re.finditer(r'id:\s*"([a-z_]+)".*?lines:\s*\[([^\]]*)\]', src, re.S):
        lines = re.findall(r'"([^"]*)"', m.group(2))
        out += [(m.group(1), lvl, text) for lvl, text in enumerate(lines, 1)]
    return out


def spell_file_name(speaker: str, spell_id: str, level: int, rep: int) -> str:
    return f"{speaker}_{spell_id}_L{level}_{rep}.wav"


def record_fixed(seconds: float) -> np.ndarray:
    import sounddevice as sd
    audio = sd.rec(int(seconds * SR), samplerate=SR, channels=1, dtype="int16")
    sd.wait()
    return audio[:, 0]


def record_until_enter(max_seconds: float) -> np.ndarray:
    """Record from now until Enter is pressed (or max_seconds pass)."""
    import sounddevice as sd
    blocks: list[np.ndarray] = []
    stop = threading.Event()
    limit = int(max_seconds * SR)

    def cb(indata, frames, t, status):
        blocks.append(indata[:, 0].copy())
        if sum(len(b) for b in blocks) >= limit:
            stop.set()

    reader = threading.Thread(target=lambda: (input(), stop.set()), daemon=True)
    reader.start()
    with sd.InputStream(samplerate=SR, channels=1, dtype="int16", callback=cb):
        stop.wait()
    if reader.is_alive():  # stopped by the time limit: let the waiting input() take its Enter
        print(f"  {max_seconds:.0f} s limit reached, press Enter")
        reader.join()
    audio = np.concatenate(blocks) if blocks else np.zeros(0, np.int16)
    return audio[:limit]


def review(audio: np.ndarray) -> str:
    """Ask what to do with a clip: keep, redo, skip or quit."""
    import sounddevice as sd
    peak = int(np.abs(audio.astype(np.int32)).max()) if len(audio) else 0
    warn = "  (very quiet, check the mic)" if peak < 1000 else "  (clipped, move back a bit)" if peak >= 32000 else ""
    print(f"  {len(audio) / SR:.1f} s recorded{warn}")
    while True:
        ans = input("  Enter = keep, r = again, p = play, s = skip, q = quit: ").strip().lower()
        if ans == "p":
            sd.play(audio, SR)
            sd.wait()
            continue
        if ans in ("", "r", "s", "q"):
            return ans or "keep"
        print("  unknown key")


def open_meta(path: Path, fields: list[str]):
    new = not path.exists()
    f = open(path, "a", newline="", encoding="utf-8")
    wr = csv.DictWriter(f, fields)
    if new:
        wr.writeheader()
    return f, wr


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--speaker", required=True, help="anonymous id, e.g. S02")
    ap.add_argument("--spells", action="store_true", help="record the game's spell lines instead of single words")
    ap.add_argument("--levels", default="1,2,3,4", help="spell mode: which levels, e.g. 1,2")
    ap.add_argument("--words", default=str(Path(__file__).with_name("words.json")))
    ap.add_argument("--reps", type=int, default=None, help="repetitions per item (default: 3 words, 1 spells)")
    ap.add_argument("--seconds", type=float, default=2.5, help="word mode: clip length")
    ap.add_argument("--max-seconds", type=float, default=15.0, help="spell mode: longest clip")
    ap.add_argument("--out", type=Path, default=ROOT / "data" / "own")
    ap.add_argument("--room", default="quiet room", help='e.g. "quiet room", "noisy room", "outdoor"')
    ap.add_argument("--device", default="built-in mic", help='e.g. "built-in mic", "phone", "headset"')
    a = ap.parse_args()
    if not re.fullmatch(r"S\d+", a.speaker):
        sys.exit("Use an anonymous speaker id like S02, never a name.")

    print("Consent: recordings stay on team devices and are used only for this course project.")
    if input("Does the speaker agree? type yes: ").strip().lower() != "yes":
        sys.exit("No consent, nothing recorded.")

    common = {"speaker_id": a.speaker, "device": a.device, "room": a.room, "consent": "yes",
              "date": date.today().isoformat()}
    if a.spells:
        levels = {int(x) for x in a.levels.split(",")}
        reps = a.reps or 1
        out = a.out / "spells"
        jobs = [(s, lvl, text, r) for s, lvl, text in load_spell_lines() if lvl in levels
                for r in range(1, reps + 1)]
        jobs = [j for j in jobs if not (out / "wav" / spell_file_name(a.speaker, j[0], j[1], j[3])).exists()]
        fields = SPELL_FIELDS
        print(f"{len(jobs)} spell lines to record. Press Enter to start, read the line, press Enter to stop.")
    else:
        reps = a.reps or 3
        out = a.out
        words = [w["word"] for w in json.load(open(a.words, encoding="utf-8"))["words"]]
        jobs = [(w, r) for w in words for r in range(1, reps + 1)]
        jobs = [j for j in jobs if not (out / "wav" / f"{a.speaker}_{j[0]}_{j[1]}.wav").exists()]
        fields = WORD_FIELDS
        print(f"{len(jobs)} words to record, {a.seconds} s each, starting when you press Enter.")
    random.shuffle(jobs)

    import soundfile as sf
    (out / "wav").mkdir(parents=True, exist_ok=True)
    f, wr = open_meta(out / "metadata.csv", fields)
    kept = 0
    with f:
        for i, job in enumerate(jobs, 1):
            while True:
                if a.spells:
                    spell, lvl, text, rep = job
                    input(f"\n[{i}/{len(jobs)}] level {lvl}:  {text}\n  Enter to start... ")
                    print("  recording, press Enter when done")
                    audio = record_until_enter(a.max_seconds)
                else:
                    word, rep = job
                    input(f"\n[{i}/{len(jobs)}] say '{word}' after pressing Enter... ")
                    audio = record_fixed(a.seconds)
                ans = review(audio)
                if ans != "r":
                    break
            if ans == "q":
                break
            if ans == "s":
                continue
            if a.spells:
                name = spell_file_name(a.speaker, spell, lvl, rep)
                row = {"spell_id": spell, "level": lvl, "rep": rep, "text": text}
            else:
                name = f"{a.speaker}_{word}_{rep}.wav"
                row = {"word": word, "rep": rep}
            sf.write(out / "wav" / name, audio, SR, subtype="PCM_16")
            wr.writerow({**common, **row, "file": f"wav/{name}"})
            f.flush()
            kept += 1
    print(f"done: {kept} clips saved in {out}")


if __name__ == "__main__":
    main()
