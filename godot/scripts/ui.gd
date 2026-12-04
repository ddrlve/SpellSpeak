extends RefCounted
## Small UI helpers so every screen shares one look.

const INK := Color(0.11, 0.07, 0.2)
const PAPER := Color(0.98, 0.95, 1.0)
const GOLD := Color(1.0, 0.86, 0.45)
const LILAC := Color(0.78, 0.68, 1.0)
const GREEN := Color(0.45, 0.9, 0.5)
const SUB := Color(1.0, 0.65, 0.25)
const BAD := Color(1.0, 0.4, 0.4)

static var _cache := {}


## JSON numbers arrive as floats; index lists must be ints so `in` and has() match.
static func ints(a: Array) -> Array:
	var out: Array = []
	for v in a:
		out.append(int(v))
	return out


static func tex(name: String) -> Texture2D:
	if not _cache.has(name):
		_cache[name] = load("res://assets/%s.png" % name)
	return _cache[name]


static func make_theme() -> Theme:
	var t := Theme.new()
	t.default_font_size = 16
	t.set_color("font_outline_color", "Label", INK)
	t.set_constant("outline_size", "Label", 6)
	t.set_color("font_color", "Label", PAPER)
	t.set_stylebox("normal", "Button", box(Color(0.32, 0.2, 0.55), GOLD, 3))
	t.set_stylebox("hover", "Button", box(Color(0.42, 0.28, 0.68), GOLD, 3))
	t.set_stylebox("pressed", "Button", box(Color(0.24, 0.14, 0.42), GOLD, 3))
	t.set_stylebox("disabled", "Button", box(Color(0.2, 0.18, 0.26), Color(0.4, 0.4, 0.45), 3))
	t.set_stylebox("focus", "Button", box(Color(0, 0, 0, 0), Color(1, 1, 1, 0.8), 2))
	t.set_color("font_color", "Button", PAPER)
	t.set_color("font_disabled_color", "Button", Color(0.6, 0.6, 0.65))
	t.set_font_size("font_size", "Button", 18)
	t.set_stylebox("panel", "PanelContainer", box(Color(0.1, 0.06, 0.18, 0.82), LILAC, 2))
	return t


static func box(bg: Color, border: Color, width: int, radius: int = 10) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	s.bg_color = bg
	s.border_color = border
	s.set_border_width_all(width)
	s.set_corner_radius_all(radius)
	s.content_margin_left = 14
	s.content_margin_right = 14
	s.content_margin_top = 8
	s.content_margin_bottom = 8
	return s


static func label(parent: Node, text: String, size: int = 16, color: Color = PAPER) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", color)
	parent.add_child(l)
	return l


static func button(parent: Node, text: String, on_press: Callable) -> Button:
	var b := Button.new()
	b.text = text
	b.custom_minimum_size = Vector2(180, 44)
	b.pressed.connect(on_press)
	parent.add_child(b)
	return b


static func sprite(parent: Node, name: String, height: float) -> TextureRect:
	var r := TextureRect.new()
	r.texture = tex(name)
	r.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	r.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	var t := r.texture
	r.size = Vector2(height * t.get_width() / t.get_height(), height)
	r.pivot_offset = r.size / 2
	r.mouse_filter = Control.MOUSE_FILTER_IGNORE
	parent.add_child(r)
	return r


static func full_rect(c: Control) -> Control:
	c.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	return c


static func backdrop(parent: Node, tint: Color, overlay: Color) -> void:
	var bg := TextureRect.new()
	bg.texture = tex("forest")
	bg.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	bg.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	bg.modulate = tint
	bg.mouse_filter = Control.MOUSE_FILTER_IGNORE
	parent.add_child(full_rect(bg))
	var shade := ColorRect.new()
	shade.color = overlay
	shade.mouse_filter = Control.MOUSE_FILTER_IGNORE
	parent.add_child(full_rect(shade))


static func centered_column(parent: Node, separation: int = 12) -> VBoxContainer:
	var center := CenterContainer.new()
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	parent.add_child(full_rect(center))
	var col := VBoxContainer.new()
	col.alignment = BoxContainer.ALIGNMENT_CENTER
	col.add_theme_constant_override("separation", separation)
	center.add_child(col)
	return col
