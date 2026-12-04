# godot

The game screen of SpellSpeak, built with Godot 4.3 or newer (tested to compile on 4.7.2). It only shows the game. The microphone, the voice activity detection, the transcript and all scoring live in the Python backend.

## Run

1. Start the backend: `cd backend`, then `python server.py`. Wait for `SpellSpeak backend (real)`.
2. Open this `godot/` folder in Godot 4.x and press Run.
3. Press Start, then press Space and say the word above the ghoul.

If the backend is not running, the title screen says so and Start stays disabled.

## Story and flow

A wizard cat walks through the forest to free the captured souls of two friends.

| Screen | What happens |
| --- | --- |
| Title | How to play, backend status, Press Start |
| Stage intro | Stage name and goal |
| Battle | Ghouls walk toward the cat. Say the word to cast |
| Result | Stage cleared or failed, with a summary: casts, top confusions, words to retry |
| Ending | The cat meets both friends again, with the session summary |

| Stage | Background | Words | Boss | Reward |
| --- | --- | --- | --- | --- |
| 1 Day Forest | day | /θ/ and /v/ vs /f/ | none, tutorial | none |
| 2 Sunset Forest | sunset tint | /ð/ and final clusters | Ghoul Rabbit | bunny soul |
| 3 Night Forest | night tint | /æ/ vs /ɛ/, mixed with /θ/ /ð/ | Ghoul Fox | fox soul |

## One cast

1. Space sends `{"type": "start", "word": "..."}`. The cat raises the wand. The ghoul keeps walking.
2. `partial` messages update "Heard" live (Jalur A, display only). `level` moves the mic meter.
3. `endpoint` freezes the ghoul while the backend scores, so a slow laptop never costs a heart.
4. `score` colors the runes per sound: green match, orange substituted, red missing or extra.
5. Damage (see `scripts/config.gd`, PLACEHOLDER values): every sound right is a critical hit. The sound the word trains (gold framed rune, `focus` from the backend) right and PER at or below `FOCUS_MAX_PER` is a hit. Otherwise the spell fizzles and a tip shows for the first wrong sound. A vowel slip alone does not fizzle the spell, because a native speaker check showed the model slips on vowels more often than on /θ/, /ð/, /v/.
6. A ghoul that reaches the cat costs 1 heart, a boss costs 2. No hearts left restarts the stage.

Making it fair and not frustrating:
- The bottom panel shows **Words** (live transcript, display only) and **Sounds** (what the phoneme model heard), plus one sentence that names the sound that was off, for example "The word was recognized, but your /ð/ sounded like /d/."
- **Listen [L]** plays the word with espeak-ng (synthetic voice). It pulses after 2 misses on the same word. After 3 misses a normal ghoul changes word.
- A miss that is close (PER at or below `CLOSE_PER`) still pushes the ghoul back ("Close!").
- Saying the word twice, or another short word around it, is not counted: the backend scores the best matching span.
- A very quiet cast shows a "sit closer to the mic" hint.
- Stages go from easier to harder sounds: /θ/ and /v/, then /ð/ and final clusters, then /æ/ vs /ɛ/.

Runs started with dev arguments (`-- --stage=2`, `--autocast`, `--port=8766`) log to `user://attempts_dev.csv`, never to the real `attempts.csv`.

The spell look follows the target sound: /θ/ fireball, /ð/ frost bite, /v/ and /f/ lightning, other targets radiant. The player always says the target word.

## Files

| File | Purpose |
| --- | --- |
| `project.godot` | Project settings, 960 by 540 window that scales |
| `main.tscn`, `main.gd` | Root scene. Screen flow and message routing |
| `scripts/net.gd` | WebSocket client, one `message` signal for every backend message |
| `scripts/battle.gd` | Stage logic and the cast state machine |
| `scripts/hud.gd` | Hearts, souls freed, transcript, mic meter, Cast button, measured timings |
| `scripts/ghoul.gd` | One ghoul with its word, runes and HP |
| `scripts/screens.gd` | Title, intro, result and ending screens, and the session summary |
| `scripts/config.gd` | Tuning in one place. Values marked PLACEHOLDER are not calibrated |
| `scripts/attempt_log.gd` | Appends each scored cast to `user://attempts.csv` |
| `scripts/ui.gd` | Shared look and small helpers |
| `assets/` | Sprites cut from the team progress deck |

## Mock banner and placeholders

A yellow banner appears whenever a message carried `"mock": true` (only with `python server.py --mock`). The PER buckets in `scripts/config.gd` are PLACEHOLDERS, and the battle screen says so in the corner until they are calibrated from our own recordings.

## Attempt log

Each scored cast appends a row to `user://attempts.csv` (Project, Open User Data Folder). Columns include the `mock` flag, PER, S, D, I, N, target and heard phonemes, the transcript, and the timings the backend measured. This file is raw material for the user testing analysis.

## Protocol

The protocol reference is the header of `backend/server.py`. Change the header first, then this client.
