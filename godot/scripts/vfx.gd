extends RefCounted
## Spell effects built from code: soft glow dots, particle trails and bursts,
## screen shake, flash and floating text. No extra assets needed.

static var _dot: Texture2D
static var _add: CanvasItemMaterial


## Additive blending: overlapping particles add up to a bright glow.
static func additive() -> CanvasItemMaterial:
	if _add == null:
		_add = CanvasItemMaterial.new()
		_add.blend_mode = CanvasItemMaterial.BLEND_MODE_ADD
	return _add


static func dot() -> Texture2D:
	if _dot == null:
		var g := Gradient.new()
		g.set_color(0, Color(1, 1, 1, 1))
		g.set_color(1, Color(1, 1, 1, 0))
		var t := GradientTexture2D.new()
		t.gradient = g
		t.fill = GradientTexture2D.FILL_RADIAL
		t.fill_from = Vector2(0.5, 0.5)
		t.fill_to = Vector2(1.0, 0.5)
		t.width = 64
		t.height = 64
		_dot = t
	return _dot


static func _fade(color: Color) -> Gradient:
	var g := Gradient.new()
	g.set_color(0, Color(color, 1.0))
	g.set_color(1, Color(color, 0.0))
	return g


## Glowing particles that follow a moving node.
static func trail(parent: Node, color: Color) -> CPUParticles2D:
	var p := CPUParticles2D.new()
	p.texture = dot()
	p.material = additive()
	p.amount = 60
	p.lifetime = 0.45
	p.local_coords = false
	p.direction = Vector2(-1, 0)
	p.spread = 25.0
	p.initial_velocity_min = 20.0
	p.initial_velocity_max = 70.0
	p.gravity = Vector2.ZERO
	p.scale_amount_min = 0.25
	p.scale_amount_max = 0.6
	p.color_ramp = _fade(color.lightened(0.2))
	parent.add_child(p)
	return p


## One shot explosion of particles at pos.
static func burst(parent: Node, pos: Vector2, color: Color, amount: int = 70, speed: float = 320.0) -> void:
	var p := CPUParticles2D.new()
	p.texture = dot()
	p.material = additive()
	p.position = pos
	p.one_shot = true
	p.explosiveness = 1.0
	p.amount = amount
	p.lifetime = 0.7
	p.spread = 180.0
	p.initial_velocity_min = speed * 0.35
	p.initial_velocity_max = speed
	p.damping_min = 200.0
	p.damping_max = 400.0
	p.gravity = Vector2(0, 120)
	p.scale_amount_min = 0.2
	p.scale_amount_max = 0.8
	p.color_ramp = _fade(color)
	parent.add_child(p)
	p.emitting = true
	parent.get_tree().create_timer(1.2).timeout.connect(p.queue_free)


## Expanding glow ring at pos.
static func glow(parent: Node, pos: Vector2, color: Color, from_size: float, to_size: float,
		time: float) -> Tween:
	var r := TextureRect.new()
	r.texture = dot()
	r.material = additive()
	r.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	r.size = Vector2(from_size, from_size)
	r.pivot_offset = r.size / 2
	r.position = pos - r.size / 2
	r.modulate = Color(color, 0.95)
	r.mouse_filter = Control.MOUSE_FILTER_IGNORE
	parent.add_child(r)
	var tw := r.create_tween().set_parallel()
	tw.tween_property(r, "scale", Vector2.ONE * (to_size / from_size), time).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(r, "modulate:a", 0.0, time)
	tw.chain().tween_callback(r.queue_free)
	return tw


static func shake(node: Control, strength: float = 10.0, time: float = 0.3) -> void:
	var base := node.position
	var tw := node.create_tween()
	var steps := 8
	for i in steps:
		var k := 1.0 - float(i) / steps
		tw.tween_property(node, "position", base + Vector2(randf_range(-1, 1), randf_range(-1, 1)) * strength * k,
			time / steps)
	tw.tween_property(node, "position", base, 0.03)


static func flash(parent: Control, color: Color, alpha: float = 0.35) -> void:
	var r := ColorRect.new()
	r.color = Color(color, alpha)
	r.mouse_filter = Control.MOUSE_FILTER_IGNORE
	parent.add_child(r)
	r.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var tw := r.create_tween()
	tw.tween_property(r, "color:a", 0.0, 0.25)
	tw.tween_callback(r.queue_free)


static func float_text(parent: Node, pos: Vector2, text: String, color: Color, size: int = 34) -> void:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", color)
	l.add_theme_constant_override("outline_size", 10)
	l.size = Vector2(240, 50)
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	l.position = pos - Vector2(120, 25)
	l.pivot_offset = l.size / 2
	l.scale = Vector2(0.5, 0.5)
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	parent.add_child(l)
	var tw := l.create_tween()
	tw.tween_property(l, "scale", Vector2(1.2, 1.2), 0.15).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_property(l, "scale", Vector2.ONE, 0.1)
	tw.tween_property(l, "position:y", l.position.y - 60, 0.7).set_ease(Tween.EASE_OUT)
	tw.parallel().tween_property(l, "modulate:a", 0.0, 0.7).set_delay(0.3)
	tw.tween_callback(l.queue_free)
