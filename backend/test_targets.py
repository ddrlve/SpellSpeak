"""Focus sound logic: which target phonemes a word trains, and whether they were heard."""
from per import align
from targets import focus_indexes, focus_ok


def test_focus_th_voiced_is_the_eth_only():
    assert focus_indexes("th_voiced", ["ð", "ɪ", "s"]) == [0]


def test_focus_final_cluster_is_consonants_after_last_vowel():
    assert focus_indexes("final_cluster", ["æ", "s", "k", "t"]) == [1, 2, 3]
    assert focus_indexes("final_cluster", ["m", "ʌ", "n", "θ", "s"]) == [2, 3, 4]


def test_focus_ok_ignores_vowel_slip_but_not_target_slip():
    ref = ["ð", "ɪ", "s"]
    assert focus_ok(align(ref, ["ð", "i", "s"]), [0]) is True     # vowel off, target right
    assert focus_ok(align(ref, ["d", "ɪ", "s"]), [0]) is False    # target heard as /d/
    assert focus_ok(align(ref, ["ɪ", "s"]), [0]) is False         # target deleted


def test_insertion_does_not_shift_focus():
    ref = ["ð", "ɪ", "s"]
    assert focus_ok(align(ref, ["ə", "ð", "ɪ", "s"]), [0]) is True
