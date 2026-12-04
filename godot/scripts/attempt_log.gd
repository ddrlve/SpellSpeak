extends RefCounted
## Appends one row per scored cast to user://attempts.csv (Project, Open User Data Folder).
## The mock column lets analysis drop mock rows. Values come only from the score message.

const PATH := "user://attempts.csv"
const DEV_PATH := "user://attempts_dev.csv"  # runs started with dev arguments (tests) go here
const HEADER := "ts,stage,word,mock,per,S,D,I,N,target_ipa,heard_ipa,heard_text,first_partial_ms,endpoint_to_score_ms,infer_s,utterance_s"


static func path() -> String:
	return DEV_PATH if not OS.get_cmdline_user_args().is_empty() else PATH


static func append(stage: int, msg: Dictionary) -> void:
	var p := path()
	var is_new := not FileAccess.file_exists(p)
	var f := FileAccess.open(p, FileAccess.WRITE if is_new else FileAccess.READ_WRITE)
	if f == null:
		push_warning("attempt log: cannot open %s" % p)
		return
	f.seek_end()
	if is_new:
		f.store_line(HEADER)
	var t: Dictionary = msg.get("timing", {})
	var first = t.get("first_partial_ms")
	f.store_csv_line(PackedStringArray([
		Time.get_datetime_string_from_system(), str(stage + 1), str(msg.get("word", "")),
		str(msg.get("mock", false)), "%.4f" % float(msg.get("per", 0.0)),
		str(msg.get("S", 0)), str(msg.get("D", 0)), str(msg.get("I", 0)), str(msg.get("N", 0)),
		" ".join(PackedStringArray(msg.get("target_ipa", []))),
		" ".join(PackedStringArray(msg.get("heard_ipa", []))),
		str(msg.get("heard_text", "")),
		"" if first == null else str(first),
		str(t.get("endpoint_to_score_ms", "")), str(t.get("infer_s", "")), str(t.get("utterance_s", "")),
	]))
	f.close()
