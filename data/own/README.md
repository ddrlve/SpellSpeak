# data/own

Our own recordings. These are the main data for evaluation and calibration, because no public set has Indonesian accented English with phoneme labels.

This is the only folder under `data/` that git tracks. Every other dataset stays out of the repository.

## Rules

1. Every clip comes from a real person who agreed to be recorded. Never generate, synthesize or fake a clip.
2. Speaker ids are anonymous, for example `S01`. Never put a real name in an id, a file name or the metadata.
3. Consent is asked once per recording session. The data stays on team devices and is used only for this course project.
4. Split by speaker, never by clip, for any calibration or fine tuning.

## Layout

| Path | Content |
| --- | --- |
| `metadata.csv` | One row per clip |
| `wav/` | 16 kHz, mono, 16 bit WAV files named `<speaker>_<word>_<rep>.wav` |

## metadata.csv columns

| Column | Meaning |
| --- | --- |
| `speaker_id` | Anonymous speaker id |
| `word` | The word that was asked for, from `backend/words.json` |
| `rep` | Repetition number of that word for that speaker |
| `file` | Path of the WAV file relative to this folder |
| `device` | Microphone used |
| `room` | Recording room, for example `quiet room` |
| `consent` | `yes` when the speaker agreed |
| `date` | Recording date |

## Add a new speaker

```powershell
python backend/record_clips.py --speaker S02 --room "quiet room" --device "built-in mic"
```

The script asks for consent, then shows each word in random order and records one clip after each Enter. After each clip: Enter keeps it, `r` records again, `p` plays it back, `s` skips, `q` quits. Clips that already exist are skipped, so a stopped session continues where it left off. It appends to `metadata.csv`. Run `python backend/record_clips.py --help` to see all options.

## Spell lines (sentences)

```powershell
python backend/record_clips.py --speaker S02 --spells --room "quiet room" --device "built-in mic"
```

Records the 56 incantations of the game (14 spells x 4 levels, read from `web/src/game/spells.ts`) in random order. Press Enter, read the line, press Enter again to stop (15 s at most). `--levels 1,2` limits the levels. Use `--room` and `--device` honestly (for example `"noisy room"`, `"phone"`), since the evaluation splits by them.

| Path | Content |
| --- | --- |
| `spells/metadata.csv` | `speaker_id, spell_id, level, rep, text, file, device, room, consent, date` |
| `spells/wav/` | `<speaker>_<spell>_L<level>_<rep>.wav` |

## What was really said

The asked text is not always what the speaker said. ASR WER must be computed against what was really said, otherwise every mispronunciation counts as a model error. Someone who did not record the clip listens and writes it down:

```powershell
python backend/transcribe_clips.py --labeler L1            # spell lines
python backend/transcribe_clips.py --labeler L1 --words    # single words
```

Enter means "said exactly as asked"; otherwise type the English words you heard (`very` for a "ferry" said with /v/, `?` for an unclear word). No model output is shown. Answers go to `spells/transcripts/<labeler>.csv` (or `transcripts/<labeler>.csv` for words) with columns `file, asked, said, same, labeler, ts`.

## Where the data is used

The Kaggle notebooks NB01, NB03 and NB04 read this folder. Its content (6 speakers, 732 clips: 396 single words + 336 spell lines) is uploaded as a private [Kaggle Dataset](https://kaggle.com/datasets/17ceebe95658fae0a8f91c1075f886f5f699266abaa66eba4460127cfd0dc308). See `docs/RUNNING.md`.
