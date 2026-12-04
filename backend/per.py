"""Phoneme Error Rate (PER) with alignment.

Reference and hypothesis are lists of IPA phoneme tokens.
PER = (S + D + I) / N, with N = number of reference phonemes.
Pure Python, no dependencies. Run `python per.py` for the self test.
"""
from __future__ import annotations


def align(ref: list[str], hyp: list[str]) -> list[tuple[str, str | None, str | None]]:
    """Levenshtein alignment. Returns ops: ('ok'|'sub'|'del'|'ins', ref_ph, hyp_ph)."""
    n, m = len(ref), len(hyp)
    dp = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n + 1):
        dp[i][0] = i
    for j in range(m + 1):
        dp[0][j] = j
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            cost = 0 if ref[i - 1] == hyp[j - 1] else 1
            dp[i][j] = min(dp[i - 1][j - 1] + cost, dp[i - 1][j] + 1, dp[i][j - 1] + 1)
    ops: list[tuple[str, str | None, str | None]] = []
    i, j = n, m
    while i > 0 or j > 0:
        if i > 0 and j > 0 and dp[i][j] == dp[i - 1][j - 1] + (0 if ref[i - 1] == hyp[j - 1] else 1):
            ops.append(("ok" if ref[i - 1] == hyp[j - 1] else "sub", ref[i - 1], hyp[j - 1]))
            i, j = i - 1, j - 1
        elif i > 0 and dp[i][j] == dp[i - 1][j] + 1:
            ops.append(("del", ref[i - 1], None))
            i -= 1
        else:
            ops.append(("ins", None, hyp[j - 1]))
            j -= 1
    ops.reverse()
    return ops


def best_window(ref: list[str], hyp: list[str]) -> tuple[int, int]:
    """Span hyp[start:end] that matches ref best, with free extra phonemes before and after.
    Used by the game so saying the word twice, or a short word before it, does not count
    as errors. On a tie the latest span wins (the player's last try)."""
    n, m = len(ref), len(hyp)
    if n == 0 or m == 0:
        return 0, m
    dp = [[0] * (m + 1) for _ in range(n + 1)]   # row 0 is all zero: free start
    for i in range(1, n + 1):
        dp[i][0] = i
        for j in range(1, m + 1):
            cost = 0 if ref[i - 1] == hyp[j - 1] else 1
            dp[i][j] = min(dp[i - 1][j - 1] + cost, dp[i - 1][j] + 1, dp[i][j - 1] + 1)
    end = min(range(m + 1), key=lambda j: (dp[n][j], -j))  # free end
    i, j = n, end
    while i > 0:
        if j > 0 and dp[i][j] == dp[i - 1][j - 1] + (0 if ref[i - 1] == hyp[j - 1] else 1):
            i, j = i - 1, j - 1
        elif dp[i][j] == dp[i - 1][j] + 1:
            i -= 1
        else:
            j -= 1
    return j, end


def per_window(ref: list[str], hyp: list[str]) -> dict:
    """PER of ref against its best matching span of hyp (see best_window).
    Adds "window": [start, end] and "outside": phonemes ignored before and after."""
    start, end = best_window(ref, hyp)
    out = per(ref, hyp[start:end])
    out["window"] = [start, end]
    out["outside"] = start + (len(hyp) - end)
    return out


def per(ref: list[str], hyp: list[str]) -> dict:
    ops = align(ref, hyp)
    s = sum(1 for o in ops if o[0] == "sub")
    d = sum(1 for o in ops if o[0] == "del")
    i = sum(1 for o in ops if o[0] == "ins")
    n = len(ref)
    value = (s + d + i) / n if n else (0.0 if not hyp else float(len(hyp)))
    errors = [{"op": o, "ref": r, "heard": h} for o, r, h in ops if o != "ok"]
    return {"per": value, "S": s, "D": d, "I": i, "N": n, "errors": errors}


# CANDIDATE normalization, not used by the game yet. The wav2vec2 espeak model and the
# espeak en-us targets sometimes write a close sound with a different symbol. NB01
# reports PER with and without this map; Dian decides which one the game uses.
NORM_MAP = {"r": "ɹ", "g": "ɡ"}  # trill or tap r written for English r; ASCII g vs IPA ɡ
NORM_DROP = ("ː", "ˑ", "ˈ", "ˌ")


def normalize(phones: list[str]) -> list[str]:
    """Drop length and stress marks, then map close symbols (NORM_MAP)."""
    out = []
    for p in phones:
        for mark in NORM_DROP:
            p = p.replace(mark, "")
        p = NORM_MAP.get(p, p)
        if p:
            out.append(p)
    return out


def _selftest() -> None:
    assert normalize(["θ", "ɹ", "iː"]) == normalize(["θ", "r", "i"]) == ["θ", "ɹ", "i"]
    assert per(["a", "b"], ["a", "b"])["per"] == 0.0
    r = per(["θ", "ɪ", "ŋ", "k"], ["t", "ɪ", "ŋ", "k"])
    assert (r["S"], r["D"], r["I"], r["N"]) == (1, 0, 0, 4)
    assert abs(r["per"] - 0.25) < 1e-9
    assert r["errors"][0] == {"op": "sub", "ref": "θ", "heard": "t"}
    r = per(["a", "b", "c"], ["a", "c"])
    assert (r["S"], r["D"], r["I"]) == (0, 1, 0)
    r = per(["a"], ["a", "x"])
    assert (r["S"], r["D"], r["I"]) == (0, 0, 1)
    r = per(["a", "b"], [])
    assert r["D"] == 2 and r["per"] == 1.0
    very = ["v", "ɛ", "ɹ", "i"]
    w = per_window(very, very * 3)
    assert w["per"] == 0.0 and w["window"] == [8, 12] and w["outside"] == 8
    w = per_window(["ð", "ɪ", "s"], ["ɪ", "z", "ð", "ɪ", "s"])   # "is this"
    assert w["per"] == 0.0 and w["outside"] == 2
    w = per_window(["θ", "ɪ", "ŋ", "k"], ["t", "ɪ", "ŋ", "k"])
    assert w["per"] == 0.25 and w["outside"] == 0
    assert per_window(["a"], [])["per"] == 1.0
    print("per.py selftest OK")


if __name__ == "__main__":
    _selftest()
