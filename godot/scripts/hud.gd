extends Control
## Battle HUD: hearts, souls freed, stage info, transcript, mic meter, Cast button.
## Shows only what the backend sent. It never invents a value.

signal cast_pressed
signal listen_pressed

const UI := preload("res://scripts/ui.gd")
const Config := preload("res://scripts/config.gd")

var _hearts: HBoxContainer
var _souls: HBoxContainer
var _stage: Label
var _progress: Label
var _banner: Label
var _heard: Label
var _sounds: Label
var _status: Label
var _hint: Label
var _latency: Label
var _meter: ProgressBar
var cast_button: Button
var listen_button: Button
var _pulse: Tween


func build(stage_name: String) -> void:
	UI.full_rect(self)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	var top := MarginContainer.new()
	for side in ["left", "right", "top"]:
		top.add_theme_constant_override("margin_" + side, 16)
	top.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(top)
	top.set_anchors_and_offsets_preset(Control.PRESET_TOP_WIDE)
	var row := HBoxContainer.new()
	row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	top.add_child(row)
	_hearts = HBoxContainer.new()
	_hearts.add_theme_constant_override("separation", 4)
	row.add_child(_hearts)
	var mid := VBoxContainer.new()
	mid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	mid.add_theme_constant_override("separation", 0)
	row.add_child(mid)
	_stage = UI.label(mid, stage_name, 18, UI.GOLD)
	_stage.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_progress = UI.label(mid, "", 14)
	_progress.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_banner = UI.label(mid, "", 13, Color(1, 0.9, 0.2))
	_banner.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var souls_col := VBoxContainer.new()
	row.add_child(souls_col)
	UI.label(souls_col, "Souls freed:", 16)
	_souls = HBoxContainer.new()
	_souls.add_theme_constant_override("separation", 6)
	_souls.alignment = BoxContainer.ALIGNMENT_END
	souls_col.add_child(_souls)
	_build_bottom()


func _build_bottom() -> void:
	var panel := PanelContainer.new()
	add_child(panel)
	# Bottom strip right of the cat, so the cat and the ghoul lane stay visible.
	panel.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_WIDE)
	panel.grow_vertical = Control.GROW_DIRECTION_BEGIN
	panel.offset_left = 290
	panel.offset_right = -16
	panel.offset_bottom = -22
	var col := VBoxContainer.new()
	col.add_theme_constant_override("separation", 4)
	panel.add_child(col)
	_heard = UI.label(col, "Words: ...", 18)
	_heard.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_sounds = UI.label(col, "", 18, UI.GOLD)
	_sounds.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_status = UI.label(col, "", 15, UI.LILAC)
	_status.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_hint = UI.label(col, "", 13, Color(0.85, 0.95, 1.0))
	_hint.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_hint.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 10)
	col.add_child(row)
	UI.label(row, "Mic", 13)
	_meter = ProgressBar.new()
	_meter.max_value = 0.25
	_meter.show_percentage = false
	_meter.custom_minimum_size = Vector2(150, 12)
	_meter.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	_meter.add_theme_stylebox_override("fill", UI.box(UI.GREEN, Color(0, 0, 0, 0), 0, 4))
	_meter.add_theme_stylebox_override("background", UI.box(Color(0, 0, 0, 0.5), Color(1, 1, 1, 0.3), 1, 4))
	row.add_child(_meter)
	listen_button = UI.button(row, "Listen [L]", func(): listen_pressed.emit())
	listen_button.custom_minimum_size = Vector2(120, 44)
	listen_button.tooltip_text = "Hear the word (synthetic voice). Listen to the gold sound."
	cast_button = UI.button(row, "Cast  [Space]", func(): cast_pressed.emit())
	cast_button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_latency = UI.label(col, "", 12, Color(0.75, 0.75, 0.8))
	_latency.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	if not Config.THRESHOLDS_CALIBRATED:
		var note := UI.label(self, "Hit thresholds: PLACEHOLDER, not calibrated", 11, Color(1, 1, 1, 0.6))
		note.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_RIGHT)
		note.grow_horizontal = Control.GROW_DIRECTION_BEGIN
		note.grow_vertical = Control.GROW_DIRECTION_BEGIN
		note.offset_right = -8
		note.offset_bottom = -4


func set_hearts(n: int) -> void:
	for c in _hearts.get_children():
		c.queue_free()
	for i in Config.START_HEARTS:
		var h := TextureRect.new()
		h.texture = UI.tex("heart")
		h.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		h.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
		h.custom_minimum_size = Vector2(34, 30)
		h.modulate = Color.WHITE if i < n else Color(0.2, 0.2, 0.25, 0.6)
		_hearts.add_child(h)


func set_souls(freed: Array) -> void:
	for c in _souls.get_children():
		c.queue_free()
	for i in Config.FRIENDS.size():
		var slot := PanelContainer.new()
		_souls.add_child(slot)
		var t := TextureRect.new()
		t.texture = UI.tex(Config.FRIENDS[i])
		t.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		t.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
		t.custom_minimum_size = Vector2(34, 34)
		t.modulate = Color.WHITE if freed[i] else Color(0, 0, 0, 0.55)
		slot.add_child(t)


func set_progress(text: String) -> void: _progress.text = text
## Live words from Jalur A. Display only: the score comes from the sounds.
func set_heard(text: String) -> void: _heard.text = "Words: " + (text if text != "" else "...")


## Sounds the phoneme model heard in the scored span.
func set_sounds(phones: Array) -> void:
	_sounds.text = "" if phones.is_empty() else "Sounds: /" + " ".join(PackedStringArray(phones)) + "/"


func pulse_listen(on: bool) -> void:
	if _pulse != null:
		_pulse.kill()
		_pulse = null
	listen_button.modulate = Color.WHITE
	if on:
		_pulse = create_tween().set_loops()
		_pulse.tween_property(listen_button, "modulate", Color(1.6, 1.4, 0.6), 0.45)
		_pulse.tween_property(listen_button, "modulate", Color.WHITE, 0.45)
func set_status(text: String) -> void: _status.text = text
func set_hint(text: String) -> void: _hint.text = text
func set_level(rms: float) -> void: _meter.value = rms
func set_mock(on: bool) -> void:
	_banner.text = "MOCK MODE: values are NOT real measurements" if on else ""


func set_latency(timing: Dictionary) -> void:
	var first = timing.get("first_partial_ms")
	var parts: Array[String] = []
	if first != null:
		parts.append("first text %d ms after mic on" % int(first))
	parts.append("score %d ms after you stopped" % int(timing.get("endpoint_to_score_ms", 0)))
	_latency.text = "Measured this cast: " + ", ".join(parts)
