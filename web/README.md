# web

SpellSpeak in the browser. Static site for Vercel; all speech recognition runs on the player's device.

## What runs where

```
Player's browser
  mic (getUserMedia) -> AudioWorklet -> resample to 16 kHz        src/audio/
  -> Web Worker: streaming zipformer on onnxruntime-web (WASM)    src/asr/
     -> partial transcript -> word alignment with the scroll      src/reading/
  -> game UI (DOM) + 2.5D scene (three.js, gsap)                   src/ui/, src/scene/

Vercel        static files only, no server code
Hugging Face  model weights, pinned commit, downloaded once and kept in the Cache API
```

The model files are the same ONNX files the Python backend uses (`backend/jalur_a.py`). `npm run check:asr` proves the browser code gives the same transcripts as the Python pipeline on the reference clips in `tools/fixtures/reference.json`.

## Commands

| Command | What it does |
| --- | --- |
| `npm install` | Install dependencies |
| `npm run dev` | Dev server on http://localhost:5173. Models are served from `../models` (run `python backend/download_models.py` once) |
| `npm test` | Unit tests: fbank vs kaldi reference, word alignment and WER, resampler, content |
| `npm run check:asr` | Browser ASR code in Node vs the Python transcripts. Exit code 1 on any difference |
| `npm run build` | Type check and production build into `dist/` |
| `npm run preview` | Serve the production build. Models come from Hugging Face, as on Vercel |
| `node tools/e2e.mjs <url> <wav> <outDir> [msedge\|chrome]` | Plays the first scroll in a real browser with Chromium's fake mic fed from a WAV, saves screenshots, prints console errors |

Without a mic, open the game with `?replay=/path/to/file.wav` to play a WAV in real time instead of the mic.

## Deploy to Vercel

1. Push the repo to GitHub.
2. In Vercel, import the repo and set **Root Directory** to `web`. The framework (Vite), build command and output folder come from `vercel.json`.
3. Deploy. `vercel.json` also sets the `Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy: credentialless` headers. They let onnxruntime use several threads and still allow the model download from Hugging Face.

Optional: set `VITE_MODEL_BASE` to host the model files somewhere else (must allow CORS).

## Numbers shown in the game

Every number is measured during that attempt on that device and can be exported from Settings ("Unduh data latihan").

| Number | Definition |
| --- | --- |
| WER | (S + D + I) / N between the scroll text and the final transcript, Levenshtein alignment over words (`src/reading/align.ts`) |
| Jeda teks (median, p95) | For each transcript change: time from the newest audio block reaching the main thread to the updated text arriving back from the worker. Does not include the model's chunk look ahead |
| RTF | Worker compute time divided by audio length for the turn |
| Stars | Game rule, not a metric: share of words heard clearly (`starsFor` in `src/game/progress.ts`) |

The exported JSON holds the transcript and these numbers per attempt. It never holds audio.

## Folder map

| Path | Content |
| --- | --- |
| `src/asr/` | fbank, zipformer greedy decoder, worker, model download and cache |
| `src/audio/` | Mic capture, AudioWorklet, resampler, WAV replay |
| `src/reading/` | Live and final word alignment, WER |
| `src/game/` | Spell book (`spells.ts`, 14 spells x 4 levels), content (levels, respellings, hints), listening turn logic, progress and export, sounds, local example voice |
| `src/scene/` | three.js stage, vector forest drawn as SVG (`forest.ts`), animated sprite actors with blink, tail and head motion (`actor.ts`, `poses.ts`), particles and light effects, spell effects per spell (`spells/`: charge, attack, defense, building blocks) |
| `src/ui/` | Screens: title, map, reading, word practice, settings |
| `tests/` | Vitest unit tests |
| `tools/` | ASR parity check, browser smoke test, spell effect screenshots (`spells.mjs`, dev server only), reference fixtures |
| `public/assets/` | Sprites copied from `godot/assets` |
| `design_references/` | Design prompts used as inspiration (Meadowbell, SkyPrompt). Kept local, git ignores it |

## Game modes

- **Mantra** (scroll reading): read a spell aloud, words light up while heard, 1 to 3 stars. 4 chapters are the 4 levels of the spell book: the same 14 spells, each with the same effect at every level, but a longer incantation with rarer words (team design, CSV "SpellSpeak spells per level").
  - Attack spells (10): every clear word grows a charge orb on the wand; when the reading ends the spell is released with power = clear words / all words. Below 25% it fizzles (design rule).
  - Defense spells (4): the ghoul gathers 5 ice shards while you read and the shield grows with each clear word; at the end the shield stops round(power x 5) shards.
  - The result sheet appears after the spell has played, and the characters always stand in the free band above the parchment.
- **Tantangan Kilat**: offered after 2 stars. Time limit, the ghoul walks closer, clear words push it back. Attempts are exported with `"challenge": true`; analyse them separately, since reading fast changes the error rate.
- **Latih kata**: single word with respelling, mouth hint, local example voice. Help grows after each miss.

## Not done yet

- Jalur B (wav2vec2 phoneme score) in the browser. Word practice currently checks what the ASR heard. See `docs/ROADMAP.md`.
- Hints in `src/game/content.ts` are drafts to check with a phonetics source.
