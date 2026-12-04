extends Control
## One ghoul: sprite, the spell word with its target phoneme runes, and HP.
## The node position is the point between its feet.

const UI := preload("res://scripts/ui.gd")

var entry: Dictionary = {}
var hp := 1
var max_hp := 1
var is_boss := false
var boss_name := ""

var _body: TextureRect
var _word: Label
var _runes: HBoxContainer
var _hp_bar: ProgressBar
var _bob := 0.0


func setup(sprite_name: String, hp_value: int, body_height: float, boss: String) -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	hp = hp_value
	max_hp = hp_value
	is_boss = boss != ""
	boss_name = boss
	_body = UI.sprite(self, sprite_name, body_height)
	_body.position = Vector2(-_body.size.x / 2, -_body.size.y)
	var col := VBoxContainer.new()
	col.alignment = BoxContainer.ALIGNMENT_END
	col.add_theme_constant_override("separation", 4)
	col.size = Vector2(320, 120)
	col.position = Vector2(-160, -_body.size.y - 126)
	col.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(col)
	if is_boss:
		var n := UI.label(col, boss_name.to_upper(), 15, UI.BAD)
		n.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_word = UI.label(col, "", 34, UI.GOLD)
	_word.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_runes = HBoxContainer.new()
	_runes.alignment = BoxContainer.ALIGNMENT_CENTER
	_runes.add_theme_constant_override("separation", 4)
	col.add_child(_runes)
	_hp_bar = ProgressBar.new()
	_hp_bar.max_value = max_hp
	_hp_bar.value = hp
	_hp_bar.show_percentage = false
	_hp_bar.custom_minimum_size = Vector2(160 if is_boss else 90, 10)
	_hp_bar.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_hp_bar.add_theme_stylebox_override("background", UI.box(Color(0, 0, 0, 0.6), Color(0, 0, 0, 0), 0, 4))
	_hp_bar.add_theme_stylebox_override("fill", UI.box(UI.BAD, Color(0, 0, 0, 0), 0, 4))
	col.add_child(_hp_bar)


func set_word(e: Dictionary, focus: Array = []) -> void:
	entry = e
	_word.text = str(e["word"]).to_upper()
	_clear_runes()
	var i := 0
	for p in e["ipa"]:
		_add_rune(str(p), UI.PAPER, Color(0.2, 0.14, 0.32, 0.9), i in focus)
		i += 1


## ops: list of {op, ref, heard} from the score message (op is ok, sub, del or ins).
## focus: indexes of target phonemes the word trains; those runes get a gold frame.
func show_result(ops: Array, focus: Array) -> void:
	_clear_runes()
	var ref_i := 0
	for o in ops:
		var op := str(o.get("op", ""))
		var is_focus: bool = op != "ins" and ref_i in focus
		match op:
			"ok": _add_rune(str(o["ref"]), Color.WHITE, Color(0.16, 0.5, 0.25, 0.95), is_focus)
			"sub": _add_rune("%s→%s" % [o["ref"], o["heard"]], Color.WHITE, Color(0.75, 0.42, 0.08, 0.95), is_focus)
			"del": _add_rune("%s?" % o["ref"], Color.WHITE, Color(0.7, 0.16, 0.16, 0.95), is_focus)
			"ins": _add_rune("+%s" % o["heard"], Color.WHITE, Color(0.7, 0.16, 0.16, 0.95), false)
		if op != "ins":
			ref_i += 1


func walk(delta: float, speed: float) -> void:
	position.x -= speed * delta
	_bob += delta * 4.0
	_body.position.y = -_body.size.y + sin(_bob) * 3.0


func take_hit(damage: int) -> bool:
	hp = max(0, hp - damage)
	var tw := create_tween()
	tw.tween_property(_hp_bar, "value", hp, 0.25)
	var flash := create_tween()
	flash.tween_property(_body, "modulate", Color(3, 3, 3), 0.06)
	flash.tween_property(_body, "modulate", Color.WHITE, 0.2)
	var shake := create_tween()
	for i in 4:
		shake.tween_property(_body, "position:x", -_body.size.x / 2 + (8 if i % 2 == 0 else -8), 0.04)
	shake.tween_property(_body, "position:x", -_body.size.x / 2, 0.04)
	return hp == 0


func vanish() -> Tween:
	var tw := create_tween().set_parallel()
	tw.tween_property(self, "modulate:a", 0.0, 0.6)
	tw.tween_property(_body, "scale", Vector2(0.2, 0.2), 0.6).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_IN)
	return tw


func target_point() -> Vector2:
	return position + Vector2(0, -_body.size.y * 0.5)


func _clear_runes() -> void:
	for c in _runes.get_children():
		c.queue_free()


func _add_rune(text: String, fg: Color, bg: Color, focus: bool = false) -> void:
	var panel := PanelContainer.new()
	var sb := UI.box(bg, UI.GOLD if focus else Color(1, 1, 1, 0.35), 3 if focus else 1, 6)
	sb.content_margin_left = 7
	sb.content_margin_right = 7
	sb.content_margin_top = 2
	sb.content_margin_bottom = 2
	panel.add_theme_stylebox_override("panel", sb)
	_runes.add_child(panel)
	UI.label(panel, text, 18, fg)
