extends Control
## One stage: ghouls walk toward the cat, the player casts by saying the word.
## State: IDLE -> LISTENING (start sent) -> SCORING (endpoint) -> ANIMATING (score) -> IDLE.
## Errors and a closed socket go back to IDLE with a visible message. No fake results.

signal finished(won: bool, summary: Array)

const UI := preload("res://scripts/ui.gd")
const Config := preload("res://scripts/config.gd")
const Hud := preload("res://scripts/hud.gd")
const Ghoul := preload("res://scripts/ghoul.gd")
const AttemptLog := preload("res://scripts/attempt_log.gd")
const VFX := preload("res://scripts/vfx.gd")

enum S { WAITING, IDLE, LISTENING, SCORING, ANIMATING, DONE }

var net: Node
var stage_index := 0
var stage: Dictionary
var bank: Array = []
var souls: Array = [false, false]

var state := S.WAITING
var hearts := Config.START_HEARTS
var summary: Array = []
var _pool: Array = []
var _queue: Array = []
var _spawned := 0
var _ghoul: Control
var _cat: TextureRect
var _hud: Control
var _layer: Control
var _misses := 0           # fizzles on the current word
var _max_rms := 0.0         # loudest mic level in the current cast
var _playing_example := false


func start(p_net: Node, p_stage: int, p_bank: Array, p_souls: Array) -> void:
	net = p_net
	stage_index = p_stage
	stage = Config.STAGES[p_stage]
	bank = p_bank
	souls = p_souls
	UI.full_rect(self)
	UI.backdrop(self, stage["tint"], stage["overlay"])
	_layer = Control.new()
	_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(UI.full_rect(_layer))
	_cat = UI.sprite(_layer, "cat_idle", 170)
	_cat.position = Config.CAT_POS - Vector2(_cat.size.x / 2, _cat.size.y * 0.75)
	_hud = Hud.new()
	add_child(_hud)
	_hud.build(stage["name"])
	_hud.cast_pressed.connect(_on_cast)
	_hud.listen_pressed.connect(_on_listen)
	_hud.set_hearts(hearts)
	_hud.set_souls(souls)
	_hud.set_heard("")
	_build_pool()
	_queue = range(stage["ghouls"])
	if not stage["boss"].is_empty():
		_queue.append("boss")
	_next_ghoul()
	_set_state(S.IDLE)
	_hud.set_status("Press Space, then say the word above the ghoul.")


func _build_pool() -> void:
	for e in bank:
		if str(e.get("target", "")) in stage["targets"]:
			_pool.append(e)
	_pool.shuffle()


func _take_word() -> Dictionary:
	var e: Dictionary = _pool.pop_front()
	_pool.append(e)
	return e


func _next_ghoul() -> void:
	if _queue.is_empty():
		_set_state(S.DONE)
		finished.emit(true, summary)
		return
	var kind = _queue.pop_front()
	_ghoul = Ghoul.new()
	_layer.add_child(_ghoul)
	if typeof(kind) == TYPE_STRING:
		var b: Dictionary = stage["boss"]
		_ghoul.setup(b["sprite"], b["hp"], 150.0 * b["scale"], b["name"])
		_hud.set_progress("Boss!")
	else:
		var sprite: String = Config.GHOUL_SPRITES[randi() % Config.GHOUL_SPRITES.size()]
		_ghoul.setup(sprite, Config.GHOUL_HP, 130.0, "")
		_spawned += 1
		_hud.set_progress("Ghoul %d of %d" % [_spawned, stage["ghouls"]])
	_ghoul.position = Vector2(Config.GHOUL_START_X + 120, Config.GHOUL_Y)
	_set_ghoul_word(_take_word())
	create_tween().tween_property(_ghoul, "position:x", Config.GHOUL_START_X, 0.8)


func _set_ghoul_word(e: Dictionary) -> void:
	_ghoul.set_word(e, e.get("focus", []))
	_misses = 0
	_hud.pulse_listen(false)


func _process(delta: float) -> void:
	if _ghoul == null or not (state == S.IDLE or state == S.LISTENING):
		return
	_ghoul.walk(delta, stage["speed"])
	if _ghoul.position.x <= Config.GHOUL_HIT_X:
		_ghoul_reached_cat()


func _ghoul_reached_cat() -> void:
	hearts -= Config.BOSS_HEART_COST if _ghoul.is_boss else Config.GHOUL_HEART_COST
	_hud.set_hearts(max(hearts, 0))
	var shake := create_tween()
	shake.tween_property(_cat, "modulate", Color(1, 0.3, 0.3), 0.1)
	shake.tween_property(_cat, "modulate", Color.WHITE, 0.3)
	if hearts <= 0:
		_set_state(S.DONE)
		_hud.set_status("The ghouls got you. Try the stage again.")
		get_tree().create_timer(1.2).timeout.connect(func(): finished.emit(false, summary))
		return
	_hud.set_status("Ouch! A ghoul touched you. Keep casting.")
	create_tween().tween_property(_ghoul, "position:x", Config.GHOUL_START_X, 0.6) \
		.set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)


func _unhandled_input(event: InputEvent) -> void:
	if not (event is InputEventKey and event.pressed and not event.echo):
		return
	if event.keycode == KEY_SPACE:
		_on_cast()
		get_viewport().set_input_as_handled()
	elif event.keycode == KEY_L:
		_on_listen()
		get_viewport().set_input_as_handled()
	elif event.keycode == KEY_R and not net.is_open:
		net.reconnect()
		_hud.set_status("Reconnecting...")


func _on_listen() -> void:
	if state != S.IDLE or _ghoul == null or _playing_example:
		return
	if not net.send({"type": "listen", "word": _ghoul.entry["word"], "slow": true}):
		_hud.set_status("Backend not connected. Run: python backend/server.py")
		return
	_playing_example = true
	_hud.pulse_listen(false)
	_set_state(state)
	_hud.set_status("Listen for the gold sound %s (synthetic voice)..." % _focus_sound(_ghoul.entry.get("focus", [])))


func _on_cast() -> void:
	if state != S.IDLE or _ghoul == null or _playing_example:
		return
	if not net.send({"type": "start", "word": _ghoul.entry["word"]}):
		_hud.set_status("Backend not connected. Run: python backend/server.py")
		return
	_ghoul.set_word(_ghoul.entry, _ghoul.entry.get("focus", []))
	_hud.set_heard("")
	_hud.set_sounds([])
	_hud.set_hint("")
	_max_rms = 0.0
	_set_state(S.LISTENING)


func _set_state(s: S) -> void:
	state = s
	_hud.cast_button.disabled = s != S.IDLE or _playing_example
	_hud.listen_button.disabled = s != S.IDLE or _playing_example
	_cat.texture = UI.tex("cat_cast" if s == S.LISTENING or s == S.SCORING or s == S.ANIMATING else "cat_idle")
	match s:
		S.LISTENING: _hud.set_status("Listening... say \"%s\"" % _ghoul.entry["word"])
		S.SCORING: _hud.set_status("Checking your sounds...")


## Called by main for every backend message while this stage is on screen.
func on_message(msg: Dictionary) -> void:
	if msg.has("type") and msg["type"] in ["ready", "partial", "score"]:
		_hud.set_mock(msg.get("mock", false))
	match msg.get("type", ""):
		"level":
			var rms := float(msg.get("rms", 0.0))
			_hud.set_level(rms)
			if state == S.LISTENING:
				_max_rms = max(_max_rms, rms)
		"listened":
			_playing_example = false
			_set_state(state)
			if state == S.IDLE:
				_hud.set_status("Now press Space and say it.")
		"partial":
			if state == S.LISTENING or state == S.SCORING:
				_hud.set_heard(str(msg.get("text", "")))
		"endpoint":
			if state == S.LISTENING:
				_set_state(S.SCORING)
		"score":
			if state == S.SCORING or state == S.LISTENING:
				_on_score(msg)
		"error":
			var detail := str(msg.get("detail", ""))
			if detail.begins_with("listen"):
				_playing_example = false
				_set_state(state)
				_hud.set_status("Example voice is not available: " + detail)
			elif state == S.LISTENING or state == S.SCORING:
				_set_state(S.IDLE)
				_hud.set_level(0)
				if detail.begins_with("timeout"):
					_hud.set_status("No voice heard. Press Space, then speak.")
					_hud.set_hint(_quiet_hint() if _max_rms < Config.QUIET_RMS else "")
				else:
					_hud.set_status("Backend error: " + detail)


func on_disconnected() -> void:
	_playing_example = false
	if state == S.LISTENING or state == S.SCORING:
		_set_state(S.IDLE)
	_hud.set_status("Backend disconnected. Restart backend/server.py, then press R.")


func _on_score(msg: Dictionary) -> void:
	_set_state(S.ANIMATING)
	_hud.set_level(0)
	AttemptLog.append(stage_index, msg)
	summary.append({"word": msg.get("word", ""), "per": float(msg.get("per", 0.0)),
		"errors": msg.get("errors", []), "mock": msg.get("mock", false)})
	var focus: Array = UI.ints(msg.get("focus", []))
	_ghoul.show_result(msg.get("ops", []), focus)
	_hud.set_latency(msg.get("timing", {}))
	var per := float(msg.get("per", 1.0))
	var focus_ok := bool(msg.get("focus_ok", false))
	var dmg := Config.damage_for(per, focus_ok)
	var spell := Config.spell_for(str(_ghoul.entry.get("target", "")))
	var sound := _focus_sound(focus)
	var heard: Array = msg.get("heard_ipa", [])
	var win: Array = msg.get("window", [0, heard.size()])
	_hud.set_sounds(heard.slice(int(win[0]), int(win[1])))
	if dmg == Config.DAMAGE_PERFECT:
		_hud.set_status("Perfect cast! Every sound was right.")
	elif dmg > 0:
		_hud.set_status("Hit! Your %s was right. Small slips elsewhere are fine." % sound)
	elif not focus_ok:
		_hud.set_status(_explain_focus(msg, focus))
	else:
		_hud.set_status("Your %s was right, but too many other sounds were off." % sound)
	var hint := _hint_for(msg.get("ops", []), focus)
	if _max_rms < Config.QUIET_RMS:
		hint = _quiet_hint()
	_hud.set_hint(hint)
	if dmg == 0:
		_misses += 1
		if _misses >= Config.FIZZLES_BEFORE_LISTEN:
			_hud.pulse_listen(true)
	_fire_spell(spell, dmg, per <= Config.CLOSE_PER)


func _focus_sound(focus: Array) -> String:
	var ipa: Array = _ghoul.entry.get("ipa", [])
	var parts: Array[String] = []
	for i in focus:
		if i < ipa.size():
			parts.append("/%s/" % ipa[i])
	return " ".join(parts) if not parts.is_empty() else "sounds"


## Plain words for the trained sound, so "Words: man" next to a fizzle makes sense.
func _explain_focus(msg: Dictionary, focus: Array) -> String:
	var ref_i := 0
	var what := ""
	for o in msg.get("ops", []):
		var op := str(o.get("op", ""))
		if op == "ins":
			continue
		if ref_i in focus and op != "ok":
			what = "your /%s/ sounded like /%s/" % [o["ref"], o["heard"]] if op == "sub" 				else "your /%s/ was not heard" % o["ref"]
			break
		ref_i += 1
	if what == "":
		what = "check your %s" % _focus_sound(focus)
	var text := str(msg.get("heard_text", ""))
	var word := str(msg.get("word", ""))
	if text.split(" ").has(word):
		return "The word was recognized, but %s." % what
	return what.capitalize() if what.begins_with("check") else what[0].to_upper() + what.substr(1) + "."


func _quiet_hint() -> String:
	return "Your voice was very quiet. Sit closer to the laptop mic (about one hand span)."


## Tip for the first wrong focus sound (by position), else for the first other wrong sound.
func _hint_for(ops: Array, focus: Array) -> String:
	var ref_i := 0
	var fallback := ""
	for o in ops:
		var op := str(o.get("op", ""))
		if op == "ins":
			continue
		var ph := str(o.get("ref", ""))
		if op != "ok" and Config.HINTS.has(ph):
			if ref_i in focus:
				return "Tip: " + Config.HINTS[ph]
			if fallback == "":
				fallback = "Tip: " + Config.HINTS[ph]
		ref_i += 1
	return fallback


func _fire_spell(spell: Dictionary, dmg: int, close: bool = false) -> void:
	var color: Color = spell["color"]
	var from := Config.CAT_POS + Vector2(62, -105)
	var to: Vector2 = _ghoul.target_point()
	# 1. Charge at the wand tip.
	VFX.glow(_layer, from, color, 30, 150 if dmg > 0 else 70, 0.3)
	VFX.burst(_layer, from, color, 25, 120)
	await get_tree().create_timer(0.22).timeout
	if state == S.DONE:
		return
	_show_spell_name(spell, dmg)
	# 2. The bolt with a particle trail.
	var size := 130.0 if dmg == Config.DAMAGE_PERFECT else (100.0 if dmg > 0 else 70.0)
	var bolt := UI.sprite(_layer, spell["sprite"], size)
	bolt.position = from - bolt.size / 2
	bolt.rotation = (to - from).angle()
	var trail := VFX.trail(_layer, color)
	trail.position = from
	var tw := create_tween()
	if dmg > 0:
		tw.set_parallel()
		tw.tween_property(bolt, "position", to - bolt.size / 2, 0.32).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN)
		tw.tween_property(trail, "position", to, 0.32).set_trans(Tween.TRANS_QUAD).set_ease(Tween.EASE_IN)
		tw.chain().tween_callback(func(): _impact(bolt, trail, dmg, color))
	else:
		var mid := from.lerp(to, 0.4) + Vector2(0, 60)
		tw.set_parallel()
		tw.tween_property(bolt, "position", mid - bolt.size / 2, 0.55).set_trans(Tween.TRANS_SINE)
		tw.tween_property(trail, "position", mid, 0.55).set_trans(Tween.TRANS_SINE)
		tw.tween_property(bolt, "scale", Vector2(0.3, 0.3), 0.55)
		tw.tween_property(bolt, "modulate", Color(0.5, 0.5, 0.55, 0.0), 0.55)
		tw.tween_property(bolt, "rotation", bolt.rotation + 2.5, 0.55)
		tw.chain().tween_callback(func():
			VFX.burst(_layer, mid, Color(0.6, 0.6, 0.65), 25, 90)
			trail.emitting = false
			get_tree().create_timer(0.5).timeout.connect(trail.queue_free)
			bolt.queue_free()
			if close:
				_push_back()
			_after_cast(false, false))


func _impact(bolt: Control, trail: CPUParticles2D, dmg: int, color: Color) -> void:
	bolt.queue_free()
	trail.emitting = false
	get_tree().create_timer(0.5).timeout.connect(trail.queue_free)
	var at: Vector2 = _ghoul.target_point()
	var big := dmg == Config.DAMAGE_PERFECT
	VFX.glow(_layer, at, color, 40, 320 if big else 220, 0.45)
	VFX.glow(_layer, at, Color.WHITE, 20, 140 if big else 90, 0.25)
	VFX.burst(_layer, at, color, 110 if big else 70, 420 if big else 300)
	VFX.flash(self, color, 0.35 if big else 0.2)
	VFX.shake(_layer, 16.0 if big else 9.0, 0.35)
	VFX.float_text(_layer, at + Vector2(-150, -10), ("CRITICAL  -%d" if big else "-%d") % dmg, color.lightened(0.3), 38 if big else 30)
	_after_cast(_ghoul.take_hit(dmg), true)


## Close but not a hit: the ghoul still loses ground, so effort always shows.
func _push_back() -> void:
	var x: float = min(_ghoul.position.x + Config.CLOSE_PUSHBACK, Config.GHOUL_START_X)
	create_tween().tween_property(_ghoul, "position:x", x, 0.35).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	VFX.float_text(_layer, _ghoul.target_point() + Vector2(-140, -10), "Close!", Color(0.8, 0.9, 1.0), 28)


func _after_cast(defeated: bool, hit: bool) -> void:
	await get_tree().create_timer(0.9).timeout
	if state == S.DONE:
		return
	if defeated:
		await _ghoul.vanish().finished
		_ghoul.queue_free()
		_ghoul = null
		_next_ghoul()
	elif hit and _ghoul.is_boss:
		_set_ghoul_word(_take_word())
	elif not hit and _misses >= Config.FIZZLES_BEFORE_SWAP:
		_set_ghoul_word(_take_word())
		_hud.set_status("Let's try another word. Come back to that one later.")
	if state != S.DONE:
		_set_state(S.IDLE)


func _show_spell_name(spell: Dictionary, dmg: int) -> void:
	var hit := dmg > 0
	var l := UI.label(_layer, spell["name"] if hit else "FIZZLE", 48 if dmg == Config.DAMAGE_PERFECT else 40,
		spell["color"] if hit else Color(0.7, 0.7, 0.75))
	l.add_theme_constant_override("outline_size", 10)
	l.size = Vector2(500, 60)
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	l.position = Vector2(230, 120)
	l.pivot_offset = l.size / 2
	l.scale = Vector2(0.4, 0.4)
	var tw := create_tween()
	tw.tween_property(l, "scale", Vector2.ONE, 0.25).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_interval(0.7)
	tw.tween_property(l, "modulate:a", 0.0, 0.4)
	tw.tween_callback(l.queue_free)
