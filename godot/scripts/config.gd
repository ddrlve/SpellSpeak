extends RefCounted
## Game tuning in one place.
## Every value marked PLACEHOLDER is a design guess, not a measurement.
## Calibrate the PER buckets from our own recordings before any claim.

const URL := "ws://127.0.0.1:8765"

# PLACEHOLDER: damage rule. Not calibrated.
# Perfect: every sound right. Hit: the sound this word trains (focus) is right and the
# rest is close enough. A native check showed vowels slip more often than /θ/ /ð/ /v/,
# so a vowel slip alone should not make the spell fizzle.
const PERFECT_PER := 0.0       # PER at or below this: full damage
const FOCUS_MAX_PER := 0.5     # with the focus sound right, PER at or below this: hit
const DAMAGE_PERFECT := 2
const DAMAGE_GOOD := 1
const CLOSE_PER := 0.67        # fizzle, but PER at or below this: "Close!", the ghoul is pushed back
const CLOSE_PUSHBACK := 80.0   # pixels
const FIZZLES_BEFORE_LISTEN := 2   # misses on one word before the Listen button pulses
const FIZZLES_BEFORE_SWAP := 3     # misses on one word before a normal ghoul changes word
const QUIET_RMS := 0.02        # loudest mic level below this: "speak closer" hint
const THRESHOLDS_CALIBRATED := false

const START_HEARTS := 3
const GHOUL_HP := 2
const BOSS_HEART_COST := 2
const GHOUL_HEART_COST := 1

# Cat and ghoul lanes in screen pixels (960 x 540 base).
const CAT_POS := Vector2(150, 395)
const GHOUL_START_X := 840.0
const GHOUL_HIT_X := 300.0
const GHOUL_Y := 345.0

# PLACEHOLDER: speed and stage content are design choices, tuned by play testing.
# Sounds go from easier to harder for Indonesian learners: /θ/ /v/, then /ð/ and final
# clusters, then the /æ/ vs /ɛ/ vowel pair (no such contrast in Indonesian).
const STAGES := [
	{
		"name": "Stage 1: Day Forest",
		"story": "Tutorial: /θ/ as in think, /v/ as in very. Say each spell word clearly.",
		"tint": Color(1.0, 1.0, 1.0),
		"overlay": Color(0, 0, 0, 0.0),
		"targets": ["th_voiceless", "v_vs_f"],
		"ghouls": 4,
		"speed": 14.0,
		"boss": {},
	},
	{
		"name": "Stage 2: Sunset Forest",
		"story": "/ð/ as in this, and clear final sounds. The Ghoul Rabbit holds your first friend's soul.",
		"tint": Color(1.0, 0.66, 0.5),
		"overlay": Color(0.35, 0.05, 0.0, 0.18),
		"targets": ["th_voiced", "final_cluster"],
		"ghouls": 4,
		"speed": 18.0,
		"boss": {"name": "Ghoul Rabbit", "sprite": "ghoul_2", "hp": 6, "scale": 1.45, "frees": 0},
	},
	{
		"name": "Stage 3: Night Forest",
		"story": "/æ/ as in man versus /ɛ/ as in men, the hardest pair. The Ghoul Fox holds your second friend's soul.",
		"tint": Color(0.42, 0.6, 0.68),
		"overlay": Color(0.0, 0.05, 0.12, 0.3),
		"targets": ["ae_vs_eh", "th_voiceless", "th_voiced"],
		"ghouls": 5,
		"speed": 22.0,
		"boss": {"name": "Ghoul Fox", "sprite": "ghoul_9", "hp": 8, "scale": 1.5, "frees": 1},
	},
]

const GHOUL_SPRITES := ["ghoul_0", "ghoul_1", "ghoul_3", "ghoul_4", "ghoul_5", "ghoul_6", "ghoul_7", "ghoul_8"]
const FRIENDS := ["friend_bunny", "friend_fox"]

# Spell look follows the target sound. The spoken word is always the target word.
const SPELLS := {
	"th_voiceless": {"name": "FIREBALL", "sprite": "spell_fireball", "color": Color(1.0, 0.55, 0.25)},
	"th_voiced": {"name": "FROST BITE", "sprite": "spell_frostbite", "color": Color(0.55, 0.85, 1.0)},
	"v_vs_f": {"name": "LIGHTNING STORM", "sprite": "spell_lightning", "color": Color(0.75, 0.6, 1.0)},
	"default": {"name": "RADIANT BURST", "sprite": "spell_radiant", "color": Color(1.0, 0.88, 0.45)},
}

# Draft hints in Indonesian (docs/GAME_DESIGN.md). Verify with a phonetics source before the report.
const HINTS := {
	"θ": "/θ/: ujung lidah di antara gigi, tanpa getaran suara.",
	"ð": "/ð/: seperti /θ/, tetapi dengan getaran suara.",
	"v": "/v/: gigi atas menyentuh bibir bawah, dengan suara.",
	"f": "/f/: gigi atas menyentuh bibir bawah, tanpa suara.",
	"æ": "/æ/: buka mulut lebih lebar daripada /ɛ/.",
	"ɛ": "/ɛ/: mulut setengah terbuka, lebih sempit dari /æ/.",
	"t": "Bunyi akhir /t/ diucapkan jelas, jangan dihilangkan.",
	"s": "Bunyi akhir /s/ diucapkan jelas, jangan dihilangkan.",
	"d": "Bunyi akhir /d/ diucapkan jelas, jangan dihilangkan.",
}


static func spell_for(target: String) -> Dictionary:
	return SPELLS.get(target, SPELLS["default"])


static func damage_for(per: float, focus_ok: bool) -> int:
	if per <= PERFECT_PER:
		return DAMAGE_PERFECT
	if focus_ok and per <= FOCUS_MAX_PER:
		return DAMAGE_GOOD
	return 0
