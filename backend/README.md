# backend

The Python side of SpellSpeak. It captures the microphone, transcribes while the player speaks, decides when the player has finished, scores the sounds, and serves a local WebSocket at `ws://127.0.0.1:8765`. Its first client, a Godot game, was removed; the game is now the browser version in `web/`, which does not use this server. The backend stays as the lab for recording data, Jalur B and experiments.

## What is real and what is mock

| Part | Status |
| --- | --- |
| Microphone capture (16 kHz, mono, continuous stream) | Real |
| Endpoint detection (Silero VAD, hesitation, timeout) | Real. Parameters are `UNCALIBRATED` placeholders |
| Jalur A, live transcript (`partial`) | Real: sherpa onnx streaming zipformer, CPU |
| Jalur B, phonemes (`score`) | Real: wav2vec2 phoneme CTC in a separate process, scored with `per.py` |
| Target phonemes (`words`, `ready`) | Real when espeak-ng is installed. Fallback fixture is marked `"mock": true` |
| `python server.py --mock` | Fake `partial` and `score` for UI work. Every mock message carries `"mock": true` |

The endpoint and the score never see text. Jalur A text is only shown to the player and used for WER.

## Files

| File | Purpose |
| --- | --- |
| `server.py` | WebSocket server. The header of this file is the protocol reference |
| `jalur_a.py` | Streaming ASR wrapper. `python jalur_a.py file.wav` prints partials as the audio streams in |
| `jalur_b.py` | Phoneme recognizer in a worker process, model loaded once |
| `targets.py` | Word bank and target phonemes from phonemizer + espeak-ng |
| `download_models.py` | Downloads both models once. After that the app runs offline |
| `speak.py` | Example voice with espeak-ng (synthetic, local) for the Listen button and the labeling tool |
| `label_clips.py` | Blind human labels of the focus sound per clip, for the trust test |
| `trust_eval.py` | Compares model and human labels, writes `results/trust_eval.json` |
| `make_english_phones.py`, `english_phones.json` | English phoneme list for the optional English only decode (experiment, off in the app) |
| `mic_stream.py` | Continuous microphone capture with a `sounddevice` callback |
| `vad_silero.py` | Wrapper around Silero VAD. One audio frame in, speech probability out |
| `endpointer.py` | Endpoint state machine. Audio frames only, no text parameter anywhere |
| `vad_config.py`, `vad_config.json` | Endpoint parameters, one block per tier, all `UNCALIBRATED` |
| `per.py` | Phoneme Error Rate with alignment (substitutions, deletions, insertions) |
| `words.json` | Candidate word bank with tier and target sound |
| `record_clips.py` | Records our own dataset clips. Not part of the app |
| `bench_rtf.py` | Measures the real time factor of the phoneme model on this machine |
| `test_*.py` | Logic tests (fake mic, stub models) and model behavior tests |

## Setup

```powershell
cd backend
pip install -r requirements.txt
python download_models.py
```

`espeak-ng` must be installed on the operating system for `phonemizer`. `torchvision`, if installed, must match the installed `torch`, otherwise `transformers` fails to import.

## Run

```powershell
python per.py                 # self test, prints "per.py selftest OK"
python -m pytest -q           # tests
python server.py              # real backend; wait for "SpellSpeak backend (real)"
python server.py --mock       # UI work only, fake partial and score
python server.py --fp32       # Jalur B without int8 (default is int8, faster on CPU)
python server.py --replay clip.wav   # test only: play a WAV instead of the mic
```

Speed: Jalur B starts as soon as the player has been quiet for about 160 ms, on the audio so far. If the player speaks again, that early result is dropped. The score message says `"early_start": true` when the early run was used. This uses audio only, never the transcript.

## Rules for this folder

1. Everything runs locally. No external speech, ASR or LLM service.
2. Microphone capture stays in Python. A client only shows the interface.
3. A number is never written down unless a script that can be rerun produced it. Mock output is never a result.
4. When the protocol changes, update the header of `server.py` first, then the client.
