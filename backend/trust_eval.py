"""Trust test: does the model agree with human ears on the trained sound?

Usage: python backend/trust_eval.py [--variants int8 fp32 int8_english]
Needs labels from label_clips.py in data/own/labels/*.csv.

Per clip: the human label (majority of labelers, unsure ignored) says whether the focus sound
was right. The model says right when focus_ok on the best matching span (same rule as the game).
Writes results/trust_eval.json and results/trust_eval_per_clip.csv. Run on the laptop: no number
is written that this run did not compute.
"""
from __future__ import annotations

import argparse
import asyncio
import csv
import json
import os
import platform
from collections import Counter, defaultdict
from datetime import datetime, timezone
from importlib import metadata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "own"
RESULTS = ROOT / "results"
VARIANTS = {"int8": (True, False), "fp32": (False, False), "int8_english": (True, True)}


def human_majority(labels: list[str]) -> bool | None:
    """True = focus sound right, False = wrong, None = no majority (or only unsure)."""
    votes = Counter(l for l in labels if l in ("correct", "wrong"))
    if votes["correct"] == votes["wrong"]:
        return None
    return votes["correct"] > votes["wrong"]


def cohen_kappa(a: list[bool], b: list[bool]) -> float | None:
    n = len(a)
    if n == 0:
        return None
    po = sum(x == y for x, y in zip(a, b)) / n
    pa, pb = sum(a) / n, sum(b) / n
    pe = pa * pb + (1 - pa) * (1 - pb)
    return None if pe == 1 else (po - pe) / (1 - pe)


def compare(rows: list[dict]) -> dict:
    """rows: {"human": bool, "model": bool, "category": str}. Model 'True' = says right."""
    def stats(rs: list[dict]) -> dict:
        tp = sum(r["human"] and r["model"] for r in rs)          # both say right
        tn = sum(not r["human"] and not r["model"] for r in rs)  # both say wrong
        fa = sum(r["human"] and not r["model"] for r in rs)      # false alarm: unfair fizzle
        miss = sum(not r["human"] and r["model"] for r in rs)    # miss: error not caught
        hc, hw = tp + fa, tn + miss
        return {"n": len(rs), "human_right": hc, "human_wrong": hw,
                "agreement": (tp + tn) / len(rs) if rs else None,
                "false_alarm_rate": fa / hc if hc else None,
                "miss_rate": miss / hw if hw else None,
                "counts": {"both_right": tp, "both_wrong": tn, "false_alarm": fa, "miss": miss}}
    by_cat = defaultdict(list)
    for r in rows:
        by_cat[r["category"]].append(r)
    return {"all": stats(rows), "by_category": {c: stats(v) for c, v in sorted(by_cat.items())}}


def load_labels(folder: Path) -> tuple[dict[str, dict], dict[str, dict[str, str]]]:
    """clip info by file, and labels as {file: {labeler: label}}."""
    info, labels = {}, defaultdict(dict)
    for path in sorted(folder.glob("*.csv")):
        with path.open(encoding="utf-8") as f:
            for r in csv.DictReader(f):
                info[r["file"]] = {"word": r["word"], "category": r["category"], "focus": r["focus"]}
                labels[r["file"]][r["labeler"]] = r["label"]
    return info, labels


def labeler_agreement(labels: dict[str, dict[str, str]]) -> dict:
    ids = sorted({l for v in labels.values() for l in v})
    out = {"labelers": len(ids), "pairs": {}}
    for i, a in enumerate(ids):
        for b in ids[i + 1:]:
            both = [(v[a], v[b]) for v in labels.values()
                    if v.get(a) in ("correct", "wrong") and v.get(b) in ("correct", "wrong")]
            out["pairs"][f"{a}-{b}"] = {"n": len(both), "kappa": cohen_kappa(
                [x == "correct" for x, _ in both], [y == "correct" for _, y in both])}
    return out


async def run_variant(name: str, clips: list[dict], data: Path = DATA) -> list[dict]:
    import soundfile as sf

    import per as per_mod
    import targets
    from jalur_b import PhonemeRecognizer

    int8, english = VARIANTS[name]
    rec = PhonemeRecognizer(int8=int8, english_only=english)
    rec.warm_up()
    words = targets.load_words()
    rows = []
    try:
        for c in clips:
            audio, _ = sf.read(data / c["file"], dtype="float32")
            if audio.ndim > 1:
                audio = audio.mean(axis=1)
            heard, infer = await rec.recognize(audio)
            ref = targets.target_ipa(c["word"])[0]
            res = per_mod.per_window(ref, heard)
            s, e = res["window"]
            focus = targets.focus_indexes(targets.word_category(c["word"], words), ref)
            ok = targets.focus_ok(per_mod.align(ref, heard[s:e]), focus)
            rows.append({"variant": name, "file": c["file"], "word": c["word"], "category": c["category"],
                         "human": c["human"], "model": ok, "per_window": res["per"],
                         "target": " ".join(ref), "heard": " ".join(heard), "infer_s": round(infer, 3)})
    finally:
        rec.close()
    return rows


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--variants", nargs="+", default=list(VARIANTS), choices=list(VARIANTS))
    ap.add_argument("--data", type=Path, default=DATA, help="folder with metadata.csv, wav/, labels/")
    ap.add_argument("--out", type=Path, default=RESULTS, help="where the JSON and CSV go")
    args = ap.parse_args()
    os.environ.setdefault("HF_HUB_OFFLINE", "1")

    info, labels = load_labels(args.data / "labels")
    if not labels:
        raise SystemExit(f"no labels in {args.data / 'labels'}. Run python backend/label_clips.py --labeler L1 first.")
    clips, no_majority = [], 0
    for f, by in labels.items():
        h = human_majority(list(by.values()))
        if h is None:
            no_majority += 1
            continue
        clips.append({"file": f, **info[f], "human": h})

    all_rows, metrics = [], {}
    for v in args.variants:
        rows = asyncio.run(run_variant(v, clips, args.data))
        all_rows += rows
        metrics[v] = compare(rows)
        a = metrics[v]["all"]
        print(f"{v}: n={a['n']} agreement={a['agreement']:.3f} false_alarm={a['false_alarm_rate']} miss={a['miss_rate']}")

    args.out.mkdir(parents=True, exist_ok=True)
    with (args.out / "trust_eval_per_clip.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(all_rows[0]))
        w.writeheader()
        w.writerows(all_rows)
    speakers = sorted({c["file"].split("/")[-1].split("_")[0] for c in clips})
    out = {
        "notebook": "trust_eval",
        "date": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "device": {"name": platform.processor() or platform.machine(), "threads": os.cpu_count(),
                   "platform": platform.platform()},
        "data": {"source": "own clips with human focus sound labels", "n_utterances": len(clips),
                 "speakers": len(speakers), "speaker_ids": speakers,
                 "clips_without_majority_excluded": no_majority},
        "labelers": labeler_agreement(labels),
        "metrics": metrics,
        "notes": "Model says right = focus_ok on the best matching span (per.per_window), same rule as the game. "
                 "false_alarm_rate = model says wrong when humans say right. miss_rate = model says right when "
                 "humans say wrong. Human label = majority, unsure ignored.",
        "versions": {p: _version(p) for p in ("torch", "transformers", "phonemizer")},
    }
    (args.out / "trust_eval.json").write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {args.out / 'trust_eval.json'} and {args.out / 'trust_eval_per_clip.csv'}")


def _version(p: str) -> str | None:
    try:
        return metadata.version(p)
    except metadata.PackageNotFoundError:
        return None


if __name__ == "__main__":
    main()
