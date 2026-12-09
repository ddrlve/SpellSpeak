"""Spell line loading and transcript normalization (no mic, no audio)."""
from record_clips import load_spell_lines, spell_file_name
from transcribe_clips import answer_to_said, normalize


def test_spell_lines_cover_the_whole_book():
    lines = load_spell_lines()
    assert len(lines) == 14 * 4
    assert len({s for s, _, _ in lines}) == 14
    assert ("fire_burn", 1, "Fire, burn the beast") in lines
    assert all(1 <= lvl <= 4 and text for _, lvl, text in lines)


def test_spell_file_name():
    assert spell_file_name("S02", "roots_bind", 3, 1) == "S02_roots_bind_L3_1.wav"


def test_transcript_answers():
    assert normalize("Fire, burn the beast!") == "fire burn the beast"
    assert answer_to_said("", "Fire, burn the beast") == "fire burn the beast"
    assert answer_to_said("  fire burn de ? ", "Fire, burn the beast") == "fire burn de ?"
    assert normalize("Their frozen throne's") == "their frozen throne's"
