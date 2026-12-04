"""Trust test metrics on hand made rows (logic only, no model, no results)."""
from trust_eval import cohen_kappa, compare, human_majority


def test_majority_ignores_unsure_and_ties():
    assert human_majority(["correct", "correct", "wrong"]) is True
    assert human_majority(["wrong", "unsure"]) is False
    assert human_majority(["correct", "wrong"]) is None
    assert human_majority(["unsure"]) is None


def test_compare_counts_false_alarm_and_miss():
    rows = [
        {"human": True, "model": True, "category": "a"},
        {"human": True, "model": False, "category": "a"},   # false alarm
        {"human": False, "model": False, "category": "b"},
        {"human": False, "model": True, "category": "b"},   # miss
    ]
    m = compare(rows)["all"]
    assert m["agreement"] == 0.5
    assert m["false_alarm_rate"] == 0.5 and m["miss_rate"] == 0.5
    assert m["counts"] == {"both_right": 1, "both_wrong": 1, "false_alarm": 1, "miss": 1}


def test_kappa_perfect_and_chance():
    assert cohen_kappa([True, False, True], [True, False, True]) == 1.0
    assert cohen_kappa([], []) is None
    assert cohen_kappa([True, True], [True, True]) is None   # no variation: undefined
