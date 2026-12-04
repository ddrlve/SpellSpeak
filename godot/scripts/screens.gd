extends RefCounted
## Builders for the non battle screens: title, stage intro, stage result, ending.

const UI := preload("res://scripts/ui.gd")
const Config := preload("res://scripts/config.gd")


static func _base(tint: Color, overlay: Color) -> Control:
	var root := Control.new()
	UI.full_rect(root)
	UI.backdrop(root, tint, overlay)
	return root


static func title(on_start: Callable, on_reconnect: Callable) -> Control:
	var root := _base(Color(0.55, 0.5, 0.85), Color(0.08, 0.03, 0.2, 0.45))
	var cat := UI.sprite(root, "cat_idle", 300)
	cat.position = Vector2(40, 200)
	var col := UI.centered_column(root, 10)
	(col.get_parent() as Control).offset_left = 300
	var t := TextureRect.new()
	t.texture = UI.tex("title")
	t.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	t.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	t.custom_minimum_size = Vector2(440, 120)
	col.add_child(t)
	UI.label(col, "Free your friends' souls by speaking English spells.", 17, UI.GOLD)
	var how := PanelContainer.new()
	col.add_child(how)
	UI.label(how, "How to play\n"
		+ "1. A ghoul walks toward you with a spell word. The gold sound is the one you train.\n"
		+ "2. Press L to hear the word, then Space to cast and say it. Words appear live.\n"
		+ "3. Stop talking. The game checks every sound and shows the Sounds it heard.\n"
		+ "4. Gold sound right: hit. Every sound right: critical. Close: the ghoul is pushed back.\n"
		+ "5. A ghoul that reaches you takes a heart. Lose 3 hearts and the stage restarts.", 15)
	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	row.add_theme_constant_override("separation", 12)
	col.add_child(row)
	var start := UI.button(row, "Press Start", on_start)
	start.name = "Start"
	start.disabled = true
	UI.button(row, "Reconnect", on_reconnect)
	var status := UI.label(col, "Connecting to backend...", 14, UI.LILAC)
	status.name = "Status"
	status.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	root.set_meta("start", start)
	root.set_meta("status", status)
	return root


static func intro(stage_index: int, on_go: Callable) -> Control:
	var s: Dictionary = Config.STAGES[stage_index]
	var root := _base(s["tint"], Color(0, 0, 0, 0.45))
	var col := UI.centered_column(root, 14)
	var n := UI.label(col, s["name"], 36, UI.GOLD)
	n.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var st := UI.label(col, s["story"], 18)
	st.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var row := CenterContainer.new()
	col.add_child(row)
	UI.button(row, "Begin", on_go).grab_focus.call_deferred()
	return root


static func result(stage_index: int, won: bool, freed_name: String, summary: Array,
		on_next: Callable) -> Control:
	var s: Dictionary = Config.STAGES[stage_index]
	var root := _base(s["tint"], Color(0, 0, 0, 0.55))
	var col := UI.centered_column(root, 10)
	var head := UI.label(col, "Stage cleared!" if won else "The ghouls won this time.", 34,
		UI.GOLD if won else UI.BAD)
	head.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	if freed_name != "":
		var row := HBoxContainer.new()
		row.alignment = BoxContainer.ALIGNMENT_CENTER
		col.add_child(row)
		var f := TextureRect.new()
		f.texture = UI.tex(freed_name)
		f.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		f.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
		f.custom_minimum_size = Vector2(110, 120)
		row.add_child(f)
		UI.label(row, "  A friend's soul is free!", 20, UI.GREEN)
	var panel := PanelContainer.new()
	col.add_child(panel)
	UI.label(panel, summary_text(summary), 15)
	var c := CenterContainer.new()
	col.add_child(c)
	UI.button(c, "Continue" if won else "Try again", on_next).grab_focus.call_deferred()
	return root


static func ending(summary: Array, on_again: Callable) -> Control:
	var root := _base(Color(1.0, 0.85, 0.95), Color(0.2, 0.05, 0.25, 0.3))
	var col := UI.centered_column(root, 12)
	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	row.add_theme_constant_override("separation", 10)
	col.add_child(row)
	for n in ["friend_bunny", "cat_idle", "friend_fox"]:
		var t := TextureRect.new()
		t.texture = UI.tex(n)
		t.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		t.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
		t.custom_minimum_size = Vector2(150, 170)
		row.add_child(t)
	var h := UI.label(col, "Together again! Your spells saved your friends.", 26, UI.GOLD)
	h.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var panel := PanelContainer.new()
	col.add_child(panel)
	UI.label(panel, summary_text(summary), 15)
	var c := CenterContainer.new()
	col.add_child(c)
	UI.button(c, "Play again", on_again).grab_focus.call_deferred()
	return root


## Session summary: casts, perfect casts, top confusions and words to retry.
## Uses only the PER and errors the backend sent.
static func summary_text(summary: Array) -> String:
	if summary.is_empty():
		return "No casts were scored."
	var perfect := 0
	var confusions := {}
	var retry := {}
	var any_mock := false
	for a in summary:
		any_mock = any_mock or a.get("mock", false)
		if float(a["per"]) == 0.0:
			perfect += 1
		else:
			retry[a["word"]] = true
		for e in a["errors"]:
			var key := ""
			match str(e.get("op", "")):
				"sub": key = "/%s/ heard as /%s/" % [e["ref"], e["heard"]]
				"del": key = "/%s/ missing" % e["ref"]
				"ins": key = "extra /%s/" % e["heard"]
			confusions[key] = confusions.get(key, 0) + 1
	var keys := confusions.keys()
	keys.sort_custom(func(a, b): return confusions[a] > confusions[b])
	var lines: Array[String] = ["Casts: %d, perfect: %d" % [summary.size(), perfect]]
	if not keys.is_empty():
		lines.append("Top confusions:")
		for k in keys.slice(0, 3):
			lines.append("  %s  (x%d)" % [k, confusions[k]])
	if not retry.is_empty():
		lines.append("Words to retry: " + ", ".join(PackedStringArray(retry.keys())))
	if any_mock:
		lines.append("MOCK data in this summary: not real measurements.")
	return "\n".join(lines)
