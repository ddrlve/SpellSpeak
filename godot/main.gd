extends Control
## SpellSpeak game flow: title, stage intro, battle, result, ending.
## The Python backend owns mic, VAD, ASR and scoring. This client only shows the game.
## Protocol reference: header of backend/server.py.

const UI := preload("res://scripts/ui.gd")
const Config := preload("res://scripts/config.gd")
const Net := preload("res://scripts/net.gd")
const Screens := preload("res://scripts/screens.gd")
const Battle := preload("res://scripts/battle.gd")

var net: Node
var bank: Array = []
var bank_mock := false
var souls := [false, false]
var session: Array = []
var stage_index := 0
var screen: Control
var _title: Control


func _ready() -> void:
	theme = UI.make_theme()
	net = Net.new()
	add_child(net)
	net.opened.connect(_on_opened)
	net.closed.connect(_on_closed)
	net.message.connect(_on_message)
	net.connect_to(_backend_url())
	_show_title()


func _swap(next: Control) -> void:
	if screen != null:
		screen.queue_free()
	screen = next
	add_child(screen)
	screen.modulate.a = 0.0
	create_tween().tween_property(screen, "modulate:a", 1.0, 0.35)


func _show_title() -> void:
	_title = Screens.title(_on_start, func(): net.reconnect())
	_swap(_title)
	_refresh_title()


func _refresh_title() -> void:
	if _title == null or not is_instance_valid(_title):
		return
	var status: Label = _title.get_meta("status")
	var start: Button = _title.get_meta("start")
	start.disabled = bank.is_empty()
	if not net.is_open:
		status.text = "Backend not running. Start it with: python backend/server.py, then Reconnect."
	elif bank.is_empty():
		status.text = "Connected. Waiting for the word list..."
	else:
		status.text = "Backend ready. %d spell words loaded.%s" % [bank.size(),
			" (MOCK targets)" if bank_mock else ""]
		start.grab_focus()


func _on_start() -> void:
	stage_index = 0
	souls = [false, false]
	session = []
	_show_intro()


func _show_intro() -> void:
	_title = null
	_swap(Screens.intro(stage_index, _start_battle))


func _start_battle() -> void:
	var b := Battle.new()
	_swap(b)
	b.start(net, stage_index, bank, souls)
	b.finished.connect(_on_stage_finished)


func _on_stage_finished(won: bool, summary: Array) -> void:
	session.append_array(summary)
	var freed := ""
	var boss: Dictionary = Config.STAGES[stage_index]["boss"]
	if won and not boss.is_empty():
		souls[boss["frees"]] = true
		freed = Config.FRIENDS[boss["frees"]]
	_swap(Screens.result(stage_index, won, freed, summary, func(): _after_result(won)))


func _after_result(won: bool) -> void:
	if not won:
		_show_intro()
		return
	stage_index += 1
	if stage_index >= Config.STAGES.size():
		_swap(Screens.ending(session, func(): _show_title()))
	else:
		_show_intro()


## `-- --port=8766` connects to a test backend on another port (SPELLSPEAK_PORT on the server).
func _backend_url() -> String:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--port="):
			return "ws://127.0.0.1:%d" % int(arg.trim_prefix("--port="))
	return Config.URL


## Dev shortcuts for testing and screenshots, never used in play:
## `-- --stage=2` opens the stage 2 battle, `--autocast` presses Cast once after 1 s.
func _dev_jump() -> void:
	var args := OS.get_cmdline_user_args()
	for arg in args:
		if arg.begins_with("--stage=") and _title != null:
			stage_index = clampi(int(arg.trim_prefix("--stage=")) - 1, 0, Config.STAGES.size() - 1)
			_title = null
			_start_battle()
			if "--autocast" in args:
				get_tree().create_timer(1.0).timeout.connect(func(): screen._on_cast())


func _on_opened() -> void:
	_refresh_title()


func _on_closed() -> void:
	bank = []
	if screen != null and screen.has_method("on_disconnected"):
		screen.on_disconnected()
	_refresh_title()


func _on_message(msg: Dictionary) -> void:
	if msg.get("type", "") == "words":
		bank = msg.get("words", [])
		for e in bank:
			e["focus"] = UI.ints(e.get("focus", []))
		bank_mock = msg.get("mock", false)
		_refresh_title()
		_dev_jump()
		return
	if screen != null and screen.has_method("on_message"):
		screen.on_message(msg)
