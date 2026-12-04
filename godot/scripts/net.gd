extends Node
## WebSocket client for the Python backend. Godot never touches audio.
## All messages arrive through one signal so the protocol stays easy to extend.

signal opened
signal closed
signal message(msg: Dictionary)

var url := ""
var ws := WebSocketPeer.new()
var is_open := false


func connect_to(u: String) -> void:
	url = u
	ws = WebSocketPeer.new()
	ws.connect_to_url(url)


func reconnect() -> void:
	ws.close()
	is_open = false
	connect_to(url)


func send(msg: Dictionary) -> bool:
	if not is_open:
		return false
	return ws.send_text(JSON.stringify(msg)) == OK


func _process(_delta: float) -> void:
	ws.poll()
	var state := ws.get_ready_state()
	if state == WebSocketPeer.STATE_OPEN:
		if not is_open:
			is_open = true
			opened.emit()
		while ws.get_available_packet_count() > 0:
			var parsed = JSON.parse_string(ws.get_packet().get_string_from_utf8())
			if typeof(parsed) == TYPE_DICTIONARY:
				message.emit(parsed)
	elif state == WebSocketPeer.STATE_CLOSED and is_open:
		is_open = false
		closed.emit()
