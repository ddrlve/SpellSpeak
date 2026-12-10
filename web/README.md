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

The browser model is the Kroko community streaming zipformer (`sherpa-onnx-streaming-zipformer-en-kroko-2025-08-06`, CC-BY-SA 4.0, [Banafo/Kroko-ASR](https://huggingface.co/Banafo/Kroko-ASR)), set in `src/asr/models.ts`. It replaced the LibriSpeech model the Python backend uses (`backend/jalur_a.py`). Its chunks are 1.28 s instead of 0.32 s, so the live text moves in bigger steps.

Spell turns use hotword biasing (`src/asr/hotwords.ts`): beam search (4) gives a bonus to text that spells the words of the line on screen, set by `HOTWORDS` in `src/asr/models.ts`. Word practice stays unbiased, so a minimal pair is not pushed toward the asked word. Word error rate with the game's word matching (`npm run eval:hotwords`, Dec 2026):

| Clips | Greedy, no bias | Beam 4 + bias 0.5 (in use) | Beam 4 + bias 1.0 |
| --- | --- | --- | --- |
| S01, 65 single words | 44.6% | 33.8% | 20.0% |
| S02, 65 single words | 27.7% | 15.4% | 3.1% |
| S02, 56 spell lines | 15.0% | 10.7% | 5.0% |
| False accept: S02 word clip written as its biased minimal pair | 6 of 62 | 9 of 62 | 21 of 62 |

Bias 1.0 lowers WER most but makes the decoder write the expected word when a minimal pair was said, so a misread word would pass. Compute goes up about 13% (RTF 0.109 to 0.123 in Node, 1 thread). Two speakers only; re-check with more.

`npm run check:asr` proves the browser code gives the same transcripts as the Python pipeline on the reference clips in `tools/fixtures/reference.json` (made by `tools/make_reference.py`).

## Commands

| Command | What it does |
| --- | --- |
| `npm install` | Install dependencies |
| `npm run dev` | Dev server on http://localhost:5173. Models are served from `../models` (run `python backend/download_models.py` once) |
| `npm test` | Unit tests: fbank vs kaldi reference, word alignment and WER, resampler, content |
| `npm run check:asr` | Browser ASR code in Node vs the Python transcripts. Exit code 1 on any difference |
| `npm run eval:hotwords` | WER per speaker on `data/own` for greedy, beam and hotword settings, plus the false accept test. Edit `CONFIGS` in the script or pass it as JSON in the `CONFIGS` env var |
| `npm run build` | Type check and production build into `dist/` |
| `npm run preview` | Serve the production build. Models come from Hugging Face, as on Vercel |
| `node tools/e2e.mjs <url> <wav> <outDir> [msedge\|chrome] [full]` | Starts the level 1 run in a real browser with Chromium's fake mic fed from a WAV: result over the ghoul, next spell without a button, pause, locked spell list. `full` plays the whole run to the summary. Saves screenshots, prints console errors |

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
| WER | (S + D + I) / N between the scroll text and the final transcript, Levenshtein alignment over words (`src/reading/align.ts`). A word counts as matched when the ASR wrote a true homophone of it (their/there, throne/thrown, sun/son), added an apostrophe (flame's), or split a compound in two (whirl pool); a word that sounds different still counts as an error |
| Jeda teks (median, p95) | For each transcript change: time from the newest audio block reaching the main thread to the updated text arriving back from the worker. Does not include the model's chunk look ahead |
| RTF | Worker compute time divided by audio length for the turn |
| Stars | Game rule, not a metric: share of words heard clearly (`starsFor` in `src/game/progress.ts`): all words = 3 stars, at least 75% = 2, at least 40% = 1, otherwise 0. Per spell and over all words of a level run |
| Ghoul HP, shards blocked | Game rules, not metrics (`src/game/run.ts`) |

The exported JSON holds the transcript and these numbers per attempt. It never holds audio. Attempts read inside a level run carry `"run": true`; the reader does not press a button between spells there, so analyse them apart from single spell attempts when the difference matters.

## Folder map

| Path | Content |
| --- | --- |
| `src/asr/` | fbank, zipformer decoder (greedy, or beam search with hotword biasing), worker, model download and cache |
| `src/audio/` | Mic capture, AudioWorklet, resampler, WAV replay |
| `src/reading/` | Live and final word alignment, WER |
| `src/game/` | Spell book (`spells.ts`, 14 spells x 4 levels), content (levels, respellings, hints), level run rules (`run.ts`: order, HP, damage, summary), listening turn logic, progress and export, sounds, local example voice |
| `src/scene/` | three.js stage, vector forest drawn as SVG (`forest.ts`), animated sprite actors with blink, tail and head motion (`actor.ts`, `poses.ts`), particles and light effects, spell effects per spell (`spells/`: charge, attack, defense, building blocks) |
| `src/ui/` | Screens: title, map, level run (`run.ts`), single spell reading, word practice, settings |
| `tests/` | Vitest unit tests |
| `tools/` | ASR parity check, browser smoke test, spell effect screenshots (`spells.mjs`, dev server only), reference fixtures |
| `public/assets/` | Character, ghoul, background and effect sprites |
| `design_references/` | Design prompts used as inspiration (Meadowbell, SkyPrompt). Kept local, git ignores it |

## Game modes

4 chapters are the 4 levels of the spell book: the same 14 spells, each with the same effect at every level, but a longer incantation with rarer words (team design, CSV "SpellSpeak spells per level"). Every reading works the same way: words light up while heard, and the spell is released with power = clear words / all words.

A reading (turn) ends when the first of these happens (`src/game/listen.ts`):

- every word of the scroll was heard: the turn ends 0.45 s later (0.9 s if the reader reached the last word but it was not clear);
- silence: after speech, the decoder emits no new token for 40 encoder frames (about 1.6 s). This comes from the ASR decoder, there is no separate VAD in the browser;
- the player presses "Selesai membaca";
- the time limit, 6 s + 1.4 s per word (`TURN_SECONDS` in `src/ui/reading.ts`).

Then the final transcript is aligned with the scroll and each word is shown as clear (lit), substituted (wavy orange underline, the heard word in a tooltip) or missed (dotted orange underline).

- Attack spells (10): every clear word grows a charge orb on the wand. Below 25% power the spell fizzles (design rule).
- Defense spells (4): the ghoul gathers 5 ice shards while you read and the shield grows with each clear word; at the end the shield stops round(power x 5) shards.

Modes:

- **Level run** (main mode, `src/ui/run.ts`, rules in `src/game/run.ts`): a level is played as one run of all 14 spells with no button in between. The mic opens by itself for each spell; after the spell plays, the result (stars, clear words, the unclear words) floats over the ghoul next to its HP bar, then the next spell comes. The order is two attacks, then one defense, repeated: A A D A A D A A D A A D A A (`RUN_ORDER`, the spell book on the map uses the same order).
  - Ghoul HP is 60. An attack hits by stars: 3 stars banishes the ghoul at once, 2 stars takes half of its full HP (30), 1 star a third (20), 0 stars (or a fizzle) nothing. A ghoul that survives an attack does not strike back (see below). Defense spells do not change ghoul HP, and only a 3-star reading blocks every shard. A ghoul still standing after the last spell runs away.
  - The cat witch has 100 HP for the whole run (bar under the top bar). Attacks are never answered: the ghoul only strikes on the 4 defense turns, and the shards that get through hurt her by the stars of the defense reading: at level 1, -30 / -20 / -10 / -0 for 0 / 1 / 2 / 3 stars. Every level above 1 adds 20% (rounded): level 2 is -36 / -24 / -12 / -0, level 3 -42 / -28 / -14 / -0, level 4 -48 / -32 / -16 / -0. So four 0-star defenses kill her at level 1 (on the 4th), and four 1-star defenses kill her from level 3 on. The loss floats over the witch as a heart with the number. At 0 HP the run is lost: it ends right away, no stars are saved, and the summary offers "Coba lagi". Constants are in `src/game/run.ts` (`GHOUL_HP`, `HIT_BY_STARS`, `PLAYER_HP`, `PLAYER_HIT_BY_STARS`, `LEVEL_STEP`).
  - No speech for 10 s, an ASR error, the Jeda button (or Esc), or hiding the tab pauses the run; the same spell starts over after "Lanjut".
  - Stars are saved only when the last spell has been read. The next level opens when the level before was played to the end with enough stars: 14 for level 2, 21 for level 3, 28 for level 4 (`UNLOCK_STARS` in `src/game/progress.ts`). Clearing level 2 frees the bunny and level 3 the fox, each with a short story scene, and clearing every level shows an ending scene (`src/ui/friend.ts`). The summary covers the whole run: stars from all words of the run, ghouls banished, shards blocked, stars per spell, words to practise, and the technical numbers (WER over all words, lag, RTF, how each turn ended, final transcript per spell).
- **Sempurnakan mantra** (single spell, `src/ui/reading.ts`): on the map every spell is a card that turns over top to bottom when tapped: a gold coin with the spell number ringed in the element colour, name, kind and stars on the front, the sentence and a practise button on the back. The panel and cards take the colour of the selected level. A card opens as soon as its spell was read once in a run of that level, also when the run is lost (`markRead` and `canPractice` in `src/game/progress.ts`; saves that finished a level under the old rule keep all its cards open). Until then it is dimmed, shows a lock and does not turn. Back on the map, each card the last run opened turns over once, one after another, from its locked face to its open face. Press "Mulai baca", read, then the result sheet with 1 to 3 stars, words to practise and technical details. It appears after the spell has played, and the characters always stand in the free band above the parchment.
- **Tantangan Kilat**: offered after 2 stars in single spell mode. Time limit, the ghoul walks closer, clear words push it back. Attempts are exported with `"challenge": true`; analyse them separately, since reading fast changes the error rate.
- **Latih kata**: single word with respelling, mouth hint, local example voice. Help grows after each miss.

## Transcript, sounds, friends

- **Transcript**: the round icon in the corner of the reading sheet opens the full live transcript under the header and hides it again (`src/ui/transcript.ts`). The choice is saved. The text is display only.
- **Dengar suaramu**: each listening turn keeps the player's own voice in memory (`src/audio/clip.ts`, 16 kHz, the same blocks the ASR gets). It is never saved to localStorage and never sent anywhere; it is gone when the screen changes. After a turn the transcript panel (the round icon on the sheet) shows a "Dengar suaramu" button next to "Yang terdengar"; it plays the reading back with the quiet start and end cut off. While the panel is closed a small dot on the icon says a recording is there. In a level run, pressing it holds the run before the next spell (state `review`): the player can listen to the end and replay it, and the run goes on when they tap anywhere outside the transcript card, press Lanjut or Space; Esc or a hidden tab ends the review and pauses. The run summary has a small play button per spell. A new listening turn stops playback first (`src/audio/playback.ts`), so the mic never hears the recording.
- **Sound effects** are synthesised in `src/game/sfx.ts` (no audio files): one sound per element, hit, hurt, banish, shield, card flip. While the mic is open only the word chime plays (`sfx.micOpen`, set by `src/game/listen.ts`), so the game does not talk into its own microphone.
- **Friends** (bunny, fox) blink with eyes measured on their sprites (`FRIEND_FACES` in `src/scene/poses.ts`); every character keeps its own random blink rhythm.

## Not done yet

- Jalur B (wav2vec2 phoneme score) in the browser. Word practice currently checks what the ASR heard. See `docs/ROADMAP.md`.
- Hints in `src/game/content.ts` are drafts to check with a phonetics source.
