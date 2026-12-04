"""Word bank and target phonemes.

The game picks the target word (closed set verification). Target phonemes come
from phonemizer + espeak-ng en-us, the same alphabet as the wav2vec2 model.
"""
from __future__ import annotations

import json
import sys
from functools import lru_cache
from pathlib import Path

WORDS_PATH = Path(__file__).with_name("words.json")

# Used only when espeak-ng is missing. Messages built from it are marked mock.
FIXTURE_IPA = {
    "think": ["θ", "ɪ", "ŋ", "k"],
    "very": ["v", "ɛ", "ɹ", "i"],
    "three": ["θ", "ɹ", "i"],
    "this": ["ð", "ɪ", "s"],
}


@lru_cache(maxsize=256)
def _espeak_ipa(word: str) -> tuple[str, ...]:
    from phonemizer import phonemize
    from phonemizer.separator import Separator

    out = phonemize(word, language="en-us", backend="espeak",
                    separator=Separator(phone=" ", word=" | ", syllable=""), strip=True)
    return tuple(p for p in out.split() if p != "|")


def target_ipa(word: str) -> tuple[list[str], bool]:
    """Returns (phonemes, from_espeak). from_espeak False means the fixture was used."""
    try:
        return list(_espeak_ipa(word.lower())), True
    except Exception as e:  # espeak-ng missing or phonemizer error
        print(f"[targets] espeak failed for '{word}': {e}", file=sys.stderr, flush=True)
        return FIXTURE_IPA.get(word.lower(), []), False


# Which target phonemes each training category is about (words.json "target").
FOCUS_SOUNDS = {
    "th_voiceless": {"θ"},
    "th_voiced": {"ð"},
    "v_vs_f": {"v", "f"},
    "ae_vs_eh": {"æ", "ɛ"},
}
VOWEL_CHARS = set("aeiouæɑɒɔəɚɛɜɪʊʌɐᵻy")


def focus_indexes(category: str, ipa: list[str]) -> list[int]:
    """Indexes in the target phonemes that the word trains.
    final_cluster: every consonant after the last vowel. Unknown category: all phonemes."""
    if category in FOCUS_SOUNDS:
        idx = [i for i, p in enumerate(ipa) if p in FOCUS_SOUNDS[category]]
        return idx or list(range(len(ipa)))
    if category == "final_cluster":
        last_vowel = max((i for i, p in enumerate(ipa) if p[0] in VOWEL_CHARS), default=-1)
        return list(range(last_vowel + 1, len(ipa))) or list(range(len(ipa)))
    return list(range(len(ipa)))


def focus_ok(ops: list[tuple[str, str | None, str | None]], focus: list[int]) -> bool:
    """True when every focus phoneme of the target was heard correctly in the alignment."""
    ref_i = 0
    wanted = set(focus)
    for op, _ref, _heard in ops:
        if op == "ins":
            continue
        if ref_i in wanted and op != "ok":
            return False
        ref_i += 1
    return True


def word_category(word: str, words: list[dict]) -> str:
    return next((w["target"] for w in words if w["word"] == word), "")


def load_words(path: Path = WORDS_PATH) -> list[dict]:
    return json.loads(path.read_text(encoding="utf-8"))["words"]


def word_tiers(words: list[dict]) -> dict[str, int]:
    return {w["word"]: int(w["tier"]) for w in words}


def word_bank(words: list[dict]) -> tuple[list[dict], bool]:
    """Words with their target phonemes for the client. Second value: all from espeak."""
    bank, real = [], True
    for w in words:
        ipa, ok = target_ipa(w["word"])
        real = real and ok
        if ipa:
            bank.append({"word": w["word"], "tier": int(w["tier"]), "target": w["target"],
                         "ipa": ipa, "focus": focus_indexes(w["target"], ipa)})
    return bank, real
