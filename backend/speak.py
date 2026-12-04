"""Example pronunciation with espeak-ng (local, en-us). Used by the game's Listen button
and by label_clips.py. The voice is synthetic: it shows which sounds the target has,
it is not a recording of a native speaker.
"""
from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

WINDOWS_DEFAULT = Path(r"C:\Program Files\eSpeak NG\espeak-ng.exe")


def espeak_path() -> str | None:
    found = shutil.which("espeak-ng")
    if found:
        return found
    return str(WINDOWS_DEFAULT) if WINDOWS_DEFAULT.exists() else None


def say(word: str, slow: bool = False) -> None:
    """Speak one word through the default speaker. Blocks until done. Raises if espeak-ng is missing."""
    exe = espeak_path()
    if exe is None:
        raise FileNotFoundError("espeak-ng not found; install it (see backend/README.md)")
    if not word.replace(" ", "").isalpha():
        raise ValueError(f"refusing to speak non word input: {word!r}")
    speed = "90" if slow else "140"
    subprocess.run([exe, "-v", "en-us", "-s", speed, "-g", "6", word], check=True,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)


if __name__ == "__main__":
    say(sys.argv[1] if len(sys.argv) > 1 else "think", slow="--slow" in sys.argv)
