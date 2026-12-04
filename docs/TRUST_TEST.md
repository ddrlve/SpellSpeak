# Trust test: does the model agree with human ears?

The game says a sound was right or wrong. Before anyone trusts that, we check it against people. This is the main evidence for "how accurate is the scoring" in the report (sections 5 and 7).

## What is measured

For each clip, people judge only the **focus sound** of the word (the gold rune in the game, for example /ð/ in "this"). The model judges the same thing with the game's own rule (`focus_ok` on the best matching span). Then:

| Metric | Meaning | Why it matters |
| --- | --- | --- |
| Agreement | Share of clips where model and humans say the same | Overall trust |
| False alarm rate | Humans say right, model says wrong | Unfair fizzles. This is what frustrates players |
| Miss rate | Humans say wrong, model says right | Errors the game lets pass |
| Kappa between labelers | How much the people agree with each other | If people disagree, no model can do better |

Results are reported per sound category (`th_voiceless`, `th_voiced`, `v_vs_f`, `ae_vs_eh`, `final_cluster`).

## Decide before you look

Fill these in **before** running `trust_eval.py`, and do not change them after seeing the numbers:

| Decision | Rule (Dian fills in) |
| --- | --- |
| A category is trusted for strict scoring when its false alarm rate is at most | [TO FILL] |
| The English only decode replaces the default when its agreement is higher by at least | [TO FILL] |
| int8 stays when its agreement is lower than fp32 by at most | [TO FILL] |

## Steps

1. Labelers: at least 2 people, ideally one with good English pronunciation (for example an English literature student). They are not the speakers of the clips they judge if possible. Use anonymous ids L1, L2.
2. Each labeler runs, with headphones:
   ```powershell
   python backend/label_clips.py --labeler L1
   ```
   Keys: `y` right, `n` wrong, `u` unsure, `r` replay, `e` example voice (synthetic), `s` skip, `q` quit and continue later. The model output is never shown, so the labels are blind.
3. More speakers make the result stronger. Record more people with `record_clips.py` (consent first), then label those clips too.
4. Run the comparison on the laptop:
   ```powershell
   python backend/trust_eval.py
   ```
   It compares three model variants: `int8` (the app default), `fp32`, and `int8_english` (English only alphabet experiment). Output: `results/trust_eval.json` and `results/trust_eval_per_clip.csv`.
5. Apply the rules from the table above. Write the decision and the numbers (from the JSON only) in the report.

## Limits to state in the report

1. Human labels are judgments, not ground truth. Report the kappa next to every agreement number.
2. Few speakers means wide uncertainty. State the number of speakers and clips.
3. The example voice is espeak-ng (synthetic). It shows the target sounds, it is not native speech.
