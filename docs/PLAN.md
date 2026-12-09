# SpellSpeak Plan

Status date: 2026-10-13. Progress presentation: Wednesday 2026-10-14. Final deadline: [TO FILL].

## Goal
A real-time, 100% local English pronunciation trainer for Indonesian learners, shown as a wizard game.
Two outputs must both work: a correct real-time transcript (Jalur A) and a phoneme-level score (Jalur B).

## What "real-time" means here
- Audio streams from the microphone continuously.
- Jalur A emits partial transcripts while the player speaks. This satisfies the real-time rule.
- Jalur B runs once per utterance, after the VAD endpoint. It is not streaming. Report its latency as "endpoint to score" and defend this split in the report.
- Record-stop-process is forbidden in the app. Recording clips for the dataset (backend/record_clips.py) is allowed because it is not the app.

## Honest constraints
- Dian's laptop has no GPU. Inference must run on CPU. Kaggle T4 helps training only, never inference speed.
- wav2vec2 phoneme model takes the whole utterance in one forward pass (verified on its model card example). Latency grows with clip length. Measure RTF on the weakest laptop before building on it.
- sherpa-onnx streaming zipformer en-2023-06-26 is trained on LibriSpeech only (native audiobook speech, per its docs page). Expect weaker accuracy on Indonesian-accented speech. This is a hypothesis to measure, not a result.
- The EdAcc paper abstract reports lower ASR performance on Indonesian English speakers (for the systems it tested). Same warning.
- No public corpus of Indonesian-accented English with phoneme labels was found. Own recordings are the main evaluation data.

## Phases
| Phase | Deliverable | Gate to pass before next phase |
| --- | --- | --- |
| P0 Setup | Repo runs: `per.py` selftest, mock server, Godot connects | Done in starter kit except Godot run |
| P1 Jalur B gate | `bench_rtf.py` numbers on the weakest laptop, saved to results/ | Decide: keep wav2vec2, quantize it, or choose a smaller model |
| P2 Own data v1 | 5+ speakers, consent, 16 kHz wav, metadata.csv (record_clips.py) | Files load, metadata complete |
| P3 Jalur B real | Real phoneme output into `per.py` inside server.py, separate process | End-to-end on a WAV file |
| P4 Jalur A real | Streaming ASR from WAV and mic, partial messages | WER computed on own data |
| P5 VAD endpoint | Silero VAD + hesitation + timeout | Endpoint never uses ASR text (assert in test) |
| P6 Game loop | Web game in `web/` (see `web/README.md`); the first Godot version was removed | Playable round |
| P7 Experiments | Notebooks NB01 to NB04: PER, WER, latency p50/p95, RTF, noise 20/10/5 dB | JSON results with machine info |
| P8 User testing | 5+ real testers, SUS, interview | Data linked to P7 results |
| P9 Report | Chapters 1 to 8, AI Usage Log | Every number traces to a results file |

## Notebook status (2026-10-13)
Numbers live only in `results/*.json`. Do not copy them here.
- [x] NB00 setup: run on Kaggle. Output: `results/NB00_setup.json`, `results/NB00_words_validation.csv`.
- [x] NB02 scratch KWS: run on Kaggle (T4). Output: `results/NB02_scratch_kws.json`. One seed, one run.
- [ ] NB01 pretrained phoneme eval: needs `data/own` uploaded as private Kaggle Dataset `spellspeak-own-clips`.
- [ ] NB03 streaming ASR eval: same dependency.
- [ ] NB04 noise conditions: same dependency, plus NB01 and NB03 first.
- [ ] NB05 fine-tune: not created (stretch).
- [ ] NB06 results report: run after the notebooks above.
- [ ] `backend/bench_rtf.py` on the weakest laptop (P1 gate).

## Status 2026-12-01
- Jalur A real: `backend/jalur_a.py`, sherpa onnx streaming zipformer, partial text while the player speaks.
- Jalur B real: `backend/jalur_b.py`, wav2vec2 phonemes in a worker process, scored with `per.py`. `server.py` no longer sends mock unless started with `--mock`.
- End to end checked with `python server.py --replay <wav>` (test mode that plays a WAV instead of the mic). Live mic play by Dian: [TO FILL].
- Godot game rebuilt from the moodboard: title, 3 stages, bosses, souls, ending, per stage summary, attempt log. That Godot version was removed on 2026-12-10; the game is now `web/`.
- Open finding to check in NB01: the phoneme model sometimes uses symbols that differ from the espeak en-us targets (for example `r` vs `ɹ`, `iː` vs `i`). This can raise PER for speech that sounds close. Decide on a documented normalization before using PER in the report.
- Play test feedback (Dian, 2026-12-01): too many unfair looking fizzles. Fixed: score on the best matching span, focus sound rule, Words and Sounds lines with an explanation, Listen button (espeak-ng), Close pushback, word swap after 3 misses, stage order by difficulty, quiet mic hint.
- Trust test ready: `backend/label_clips.py` (blind human labels) and `backend/trust_eval.py` (model vs humans, three variants). Needs labels from at least 2 people. See docs/TRUST_TEST.md. Decision rules must be written there before running.
- Next design step (agreed direction, not started): level map with 1 to 3 stars per level plus a small 2D walkable forest. Desktop only; mobile is future work because the models run in the Python backend.
- Still open: NB01, NB03, NB04 runs, trust test labels, PER bucket calibration, 5 real user tests, report. Final deadline about 2026-12-15 per Dian (confirm).

## Backend status (2026-10-23)
- P5 VAD endpoint: implemented (Silero VAD, hesitation, timeout) and wired to the mic in `backend/server.py`. Parameters in `backend/vad_config.json` are UNCALIBRATED placeholders. Test for "endpoint never uses ASR text" is `backend/test_endpointer.py` (audio-only signatures, no ASR imports). Verified with a real mic by Dian: [TO FILL].
- Utterance audio is kept in memory (`Session.utterance`) for Jalur B. Not processed yet.
- Still mock: `ready`, `partial`, `score`.
- Calibration of the VAD parameters needs own recordings (P2).

## Schedule to Wednesday
- Sat 10 Oct: P0 finish (run Godot), P1 start (collect 10 to 20 clips, run bench_rtf.py), tell lecturer the scratch vs pretrained scope.
- Sun 11 Oct: Kaggle NB02 (scratch KWS). Start P3.
- Mon 12 Oct: NB01 on L2-ARCTIC subset and own clips. Start P4 from WAV files.
- Tue 13 Oct: slides, backup demo video, rehearsal.
- Wed 14 Oct: present. Say clearly what is real, what is mock, what is not built.

## Open decisions (owner: Dian)
- [ ] Lecturer confirms the scratch vs pretrained task (closed-set word classification vs something else).
- [ ] Team size and who records, who labels phonemes.
- [ ] Laptop OS and CPU of the weakest team laptop.
- [ ] Final deadline and demo date.
- [ ] Jalur A engine after benchmark: zipformer vs Vosk small.

## Rules that never change
No invented numbers: every metric comes from a rerunnable script and a results file. Mock output is never a result. Log AI usage in AI_USAGE_LOG.md.
