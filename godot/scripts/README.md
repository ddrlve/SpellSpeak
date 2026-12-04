# godot/scripts

Scripts of the desktop game. `godot/main.gd` is the entry point and switches between screens.

| Script | Role |
| --- | --- |
| `net.gd` | WebSocket client to the Python backend (`ws://127.0.0.1:8765`) |
| `battle.gd` | One stage: ghouls walk in, the player casts by saying the word |
| `ghoul.gd` | One ghoul: sprite, spell word, phoneme runes, HP |
| `hud.gd` | Hearts, souls, live transcript, mic meter, Cast button |
| `screens.gd` | Title, stage intro, stage result, ending screens |
| `vfx.gd` | Spell effects made from code: glow, particles, shake, floating text |
| `ui.gd` | Shared colors and UI helpers |
| `config.gd` | Game tuning. Values marked PLACEHOLDER are guesses, not measurements |
| `attempt_log.gd` | Writes one CSV row per scored cast to the Godot user folder |
