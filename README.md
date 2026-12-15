<p align="center">
  <img src="docs/assets/spellspeak-hero-update.svg" alt="SpellSpeak banner: the cat witch with a star wand in a sunny forest, the SpellSpeak title, Speech Recognition Kelompok 5, team Dian, Vania, Vanny, Luiza, Catherine Zaneta, Catherine Sharon, and the tagline Real-time local English pronunciation trainer." width="100%">
</p>

# SpellSpeak

SpellSpeak is a pronunciation trainer for people learning to speak English, played as a wizard game in the browser.
You are a cat witch. You read spells out loud, the game listens while you speak, and every word it hears clearly
makes your spell stronger against the ghouls.

**Play: [spell-speak.vercel.app](https://spell-speak.vercel.app/)** (Chrome or Edge, laptop or phone, a microphone is needed)

All speech recognition runs on your own device, inside the browser. No audio leaves the device and no cloud speech or LLM API is used.
Vercel only serves the static page; the model weights are downloaded from Hugging Face once and kept in the browser cache.

Course project for COMP6822001 Speech Recognition (BINUS).

## How to play

1. Open the link, allow the microphone and wait until the model has loaded.
2. Pick a level on the map and press **Mainkan level**. A level is one run of 14 spells against a line of ghouls, with no button in between.
3. Read the spell on the parchment out loud. Each word lights up as soon as it is heard. The mic opens by itself for every spell.
4. The spell is released with the share of words read clearly as its power.
   - **Attack spells** (10) take HP from the ghoul. Three stars banish it at once.
   - **Defense spells** (4) raise a shield against the ghoul's ice shards.
   - You have HP for the whole run. Weak readings let the ghoul hurt you; at 0 HP the run is lost.
5. After the last spell you get stars, the words to practise and the technical numbers of the run.

More to do:

- **Sempurnakan mantra**: every spell is a card on the map. A card opens as soon as you read its spell in a level run, even if you lose that run. Tap it to turn it over and see the sentence, then practise that spell alone.
- **Latih kata**: practise one word with an easy respelling, a mouth hint and an example voice.
- **Tantangan Kilat**: a timed version of a spell you already read well.
- **Transcript**: the small icon in the corner of the parchment shows the full live transcript, and hides it again.
- **Friends**: clearing levels frees a bunny and a fox who stay by your side.

### Levels

All 4 levels use the same 14 spells with the same effects. Each level makes the incantations longer and the words rarer.
You need enough stars in a level to open the next one (14, 21 and 28 stars for levels 2, 3 and 4).

| Level | Name | What changes |
| --- | --- | --- |
| 1 | Hutan Pagi | Short spells, three to four words |
| 2 | Lembah Senja | Same effects, longer spells |
| 3 | Rawa Bintang | Rarer words such as scorch, fracture, boulders |
| 4 | Rimba Gerhana | The longest spells and the hardest words |

## Why

Many people learning to speak English swap sounds that their native language does not have:
`/θ/` and `/ð/` (_think_, _this_), `/v/` vs `/f/` (_very_, _ferry_), `/æ/` vs `/ɛ/` (_bad_, _bed_),
and final consonant clusters (_asked_, _months_). SpellSpeak makes reading aloud a game, shows right away which
words were not heard clearly, and gives short tips for the hard sounds.

## How it works

The code and docs use two Indonesian words: **Jalur** means "track" or "lane".

| Part | What it does | Where it runs |
| --- | --- | --- |
| Jalur A, live transcript | Streaming zipformer ASR (sherpa-onnx model, Kroko 2025-08-06) on onnxruntime-web. Writes the transcript while you speak | In the browser (`web/src/asr/`) |
| Word alignment | Lines up the transcript with the spell, lights words, computes WER and stars | In the browser (`web/src/reading/`) |
| End of a turn | Every word heard, or silence from the decoder, or the time limit, or the button | In the browser (`web/src/game/listen.ts`) |
| Jalur B, sound judge | `facebook/wav2vec2-lv-60-espeak-cv-ft` writes the phonemes of the whole utterance; `per.py` compares them with the expected phonemes (PER) | Python backend and Kaggle notebooks. Not in the browser yet |
| Game | Screens in the DOM, 2.5D scene with three.js and GSAP, sounds made with Web Audio | In the browser (`web/src/ui/`, `web/src/scene/`) |

```mermaid
flowchart LR
  Mic(["You read the spell"]) --> ASR["Jalur A<br/>streaming ASR in the browser"]
  ASR --> Live["Words light up<br/>while you speak"]
  ASR --> Align["Align with the spell<br/>WER and stars"]
  Spell(["Spell text"]) --> Align
  Align --> Game["Spell power, ghoul HP,<br/>words to practise"]
```

The **Phoneme Error Rate** that Jalur B reports is `PER = (S + D + I) / N`: substituted, deleted and inserted phonemes
over the number of expected phonemes. It checks sounds, not words, so a lucky word guess cannot hide a wrong sound.
Bringing Jalur B into the browser is still open (see [docs/ROADMAP.md](docs/ROADMAP.md)).

**Evidence rules**

- Inference is 100% local: no external speech, ASR or LLM API.
- Every WER, PER, latency or RTF number comes from a rerunnable script or notebook that writes to `results/`, or is measured in the game during that attempt and exported from Settings. Mock output is never a result.
- Kaggle GPU or CPU numbers are not laptop numbers.

## Status

| Part | State |
| --- | --- |
| Web game | Live on Vercel: 4 levels, level runs with HP, single spell practice, word practice, export of attempt data |
| Jalur A in the browser | Works. `npm run check:asr` compares it with the Python pipeline on reference clips |
| Jalur B (phonemes, PER) | Works in the Python backend. Not in the browser yet |
| VAD parameters (Python backend) | Placeholders, not calibrated yet |
| Own recordings | 6 consenting speakers (S01 to S06), 732 clips: 396 single words + 336 spell lines (`data/own/`, [Kaggle dataset](https://kaggle.com/datasets/17ceebe95658fae0a8f91c1075f886f5f699266abaa66eba4460127cfd0dc308)) |
| User testing | Planned, see [docs/USER_TESTING.md](docs/USER_TESTING.md) |

No accuracy, WER, PER or latency numbers are reported in this README. They appear only in files in `results/`
written by a script or notebook that can be rerun.

## Run it yourself

Web game:

```powershell
cd web
npm install
npm run dev        # http://localhost:5173
npm test
```

The dev server serves the models from `models/`. Download them once with `python backend/download_models.py`.
Details in [web/README.md](web/README.md).

Python backend (recording, Jalur B, experiments):

```powershell
cd backend
pip install -r requirements.txt
python per.py                                    # PER selftest
python record_clips.py --speaker S01 --spells    # record your own clips
```

`espeak-ng` must be installed on the OS for phonemizer. The full guide, including Kaggle and datasets, is in
[docs/RUNNING.md](docs/RUNNING.md).

## Repository

```
web/       the game: browser ASR, game screens, 3D scene (deployed to Vercel)
backend/   Python lab: Jalur A and B, VAD, PER, clip recorder, benchmarks
kaggle/    Kaggle notebooks NB00 to NB06
data/own/  our own recordings, consented speakers only
docs/      plan, datasets, notebooks, game design, run guide, user testing
results/   JSON and CSV written by notebooks and scripts
```

## Docs

- [web/README.md](web/README.md): how the web game works, commands, game rules, numbers shown in the game
- [docs/RUNNING.md](docs/RUNNING.md): how to run locally and on Kaggle
- [docs/PLAN.md](docs/PLAN.md): phases and gates
- [docs/ROADMAP.md](docs/ROADMAP.md): the plan for the web version
- [docs/DATASETS.md](docs/DATASETS.md): datasets, licences, own recording protocol
- [docs/NOTEBOOKS.md](docs/NOTEBOOKS.md): what each Kaggle notebook measures
- [docs/USER_TESTING.md](docs/USER_TESTING.md): tasks, questionnaire and interview for real testers
- [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md): the original design intent

## Links

| What | Link |
| --- | --- |
| Play the game | [spell-speak.vercel.app](https://spell-speak.vercel.app/) |
| Source code | [github.com/ddrlve/SpellSpeak](https://github.com/ddrlve/SpellSpeak) |
| Browser ASR model (Kroko streaming zipformer, CC-BY-SA 4.0) | [Banafo/Kroko-ASR](https://huggingface.co/Banafo/Kroko-ASR), [sherpa-onnx conversion](https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-en-kroko-2025-08-06) |
| Python backend ASR model (streaming zipformer) | [sherpa-onnx-streaming-zipformer-en-2023-06-26](https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-en-2023-06-26) |
| Own recordings on Kaggle (6 speakers, 732 clips) | [Kaggle dataset](https://kaggle.com/datasets/17ceebe95658fae0a8f91c1075f886f5f699266abaa66eba4460127cfd0dc308) |
| Phoneme model | [facebook/wav2vec2-lv-60-espeak-cv-ft](https://huggingface.co/facebook/wav2vec2-lv-60-espeak-cv-ft) |
| Voice activity detection (Python backend) | [Silero VAD](https://github.com/snakers4/silero-vad) |
| ASR engine | [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) |

## Credits

- Browser ASR model: Kroko community streaming zipformer ([Banafo/Kroko-ASR](https://huggingface.co/Banafo/Kroko-ASR)), CC-BY-SA 4.0.
- Phoneme model: [facebook/wav2vec2-lv-60-espeak-cv-ft](https://huggingface.co/facebook/wav2vec2-lv-60-espeak-cv-ft).
