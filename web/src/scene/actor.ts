/**
 * A character drawn from one of our PNG sprites, brought to life in code:
 * breathing, a wind sway that bends the top more than the feet, squash and
 * stretch, a hit flash, a noise dissolve with a glowing edge, and a soft
 * contact shadow. The root sits between the feet.
 */
import * as THREE from "three";
import type { FriendFace, Pose } from "./poses";

const vertex = /* glsl */ `
uniform float uTime;
uniform float uSway;
uniform float uPhase;
uniform float uAlive;
uniform float uHead;
uniform float uAspect;
uniform vec2 uTail;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 p = position;
  if (uAlive > 0.0) {
    // Tail: a wave that grows toward its tip.
    float tw = smoothstep(uTail.x, uTail.x * 0.3, uv.x) * smoothstep(uTail.y + 0.08, uTail.y - 0.1, uv.y) * smoothstep(0.02, 0.12, uv.y);
    float wave = uTime * 3.1 + uPhase - uv.x * 11.0;
    p.y += sin(wave) * 0.045 * tw * uAlive;
    p.x += cos(wave * 0.8) * 0.02 * tw * uAlive;
    // Head and hat tilt around the neck, bending smoothly into the body.
    float hw = smoothstep(0.3, 0.55, uv.y) * smoothstep(0.1, 0.3, uv.x + uv.y * 0.3);
    float a = uHead * hw;
    vec2 q = vec2((p.x - 0.03) * uAspect, p.y - 0.36);
    q = mat2(cos(a), sin(a), -sin(a), cos(a)) * q;
    p.x = q.x / uAspect + 0.03;
    p.y = q.y + 0.36;
    // The hat tip follows a moment later.
    float tip = smoothstep(0.78, 1.0, uv.y) * smoothstep(0.5, 0.15, uv.x);
    p.y += sin(uTime * 2.3 + uPhase - 1.1) * 0.014 * tip * uAlive;
    p.x += sin(uTime * 1.5 + uPhase - 0.6) * 0.016 * tip * uAlive;
  }
  float k = uv.y * uv.y;
  p.x += sin(uTime * 1.7 + uPhase) * uSway * k + sin(uTime * 3.1 + uPhase) * uSway * 0.25 * k;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const fragment = /* glsl */ `
uniform sampler2D map;
uniform float uFlash;
uniform float uOpacity;
uniform float uDissolve;
uniform vec3 uTint;
uniform vec3 uEdge;
uniform float uBlink;
uniform vec4 uEyeA;
uniform vec4 uEyeB;
uniform vec3 uLid;
uniform vec3 uGlowColor;
uniform float uGlow;
uniform float uClip;
uniform float uGroundCut;
varying vec2 vUv;

/* Closes an eyelid from the top over one eye ellipse. */
vec3 eyelid(vec3 col, vec4 eye) {
  if (uBlink <= 0.0 || eye.z <= 0.0) return col;
  vec2 d = (vUv - eye.xy) / (eye.zw * 1.1);
  if (dot(d, d) > 1.0) return col;
  float edge = 1.0 - 2.1 * uBlink + 0.25 * d.x * d.x;
  if (d.y < edge) return col;
  // A soft curved lash line, so a closed eye reads as a happy blink and not a hole.
  float lash = abs(d.y - (0.34 * d.x * d.x - 0.3));
  if (uBlink > 0.6 && lash < 0.09 && abs(d.x) < 0.82) return vec3(0.55, 0.27, 0.12);
  return uLid;
}

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

void main() {
  vec4 c = texture2D(map, vUv);
  if (c.a < 0.02) discard;
  // Sinking into the ground (whirlpool): hide what is below the surface.
  if (vUv.y < uClip) discard;
  // The art has a pale ground ellipse under the feet; the scene draws its own shadow.
  // Pale-furred friends (bunny, fox) turn it off, or their feet would vanish.
  if (uGroundCut > 0.5 && vUv.y < 0.075 && dot(c.rgb, vec3(0.299, 0.587, 0.114)) > 0.34) discard;
  c.rgb = eyelid(eyelid(c.rgb, uEyeA), uEyeB);
  float shade = mix(0.8, 1.06, smoothstep(0.0, 1.0, vUv.y));
  vec3 col = c.rgb * uTint * shade;
  // Element light on the body (burning, electric, frost), stronger on bright parts.
  col += uGlowColor * uGlow * (0.35 + 0.65 * dot(c.rgb, vec3(0.333)));
  col = mix(col, vec3(1.0), uFlash);
  if (uDissolve > 0.0) {
    float n = noise(vUv * 9.0) * 0.7 + noise(vUv * 27.0) * 0.3;
    if (n < uDissolve) discard;
    float edge = 1.0 - smoothstep(0.0, 0.09, n - uDissolve);
    col = mix(col, uEdge * 4.0, edge);
  }
  gl_FragColor = vec4(col, c.a * uOpacity);
}`;

/**
 * Light that hugs the outline of the sprite, for dark levels. The sprite's own
 * alpha is blurred at three radii (a tight rim, a middle ring, a wide soft halo)
 * and drawn only where the sprite is not, so it follows the real silhouette,
 * including the sway and the tail. Drawn on a quad larger than the sprite.
 */
const rimFragment = /* glsl */ `
uniform sampler2D map;
uniform vec3 uAuraColor;
uniform float uAuraStrength;
uniform vec2 uR1;
uniform vec2 uR2;
uniform vec2 uR3;
uniform float uOpacity;
uniform float uDissolve;
varying vec2 vUv;

// Only the solid body counts: the faint ground shadow some sprites carry must not glow.
float S(vec2 uv) {
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
  return smoothstep(0.3, 0.7, texture2D(map, uv).a);
}
// What may glow: the same, minus the strip at the feet where that ground shadow sits.
float A(vec2 uv) {
  return S(uv) * smoothstep(0.03, 0.1, uv.y);
}
// A ring of taps; each ring starts at its own angle so the rings do not line up into a polygon.
float ring(vec2 r, float turn) {
  float s = 0.0;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 0.523599 + turn;
    s += A(vUv + vec2(cos(a), sin(a)) * r);
  }
  return s / 12.0;
}

void main() {
  float self = S(vUv);
  float glow = ring(uR1, 0.1) + 0.45 * ring(uR2, 0.31) + 0.28 * ring(uR3, 0.47);
  glow = min(glow, 1.0) * (1.0 - self);
  float k = glow * uAuraStrength * uOpacity * (1.0 - uDissolve);
  if (k < 0.004) discard;
  gl_FragColor = vec4(uAuraColor, k);
}`;

/** A quad like the sprite's but `m` bigger on every side, with uv still 0..1 over the sprite itself. */
function paddedQuad(m: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(1 + 2 * m, 1 + 2 * m, 36, 36).translate(0, 0.5, 0);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) + 0.5, pos.getY(i));
  return g;
}

export interface ActorOptions {
  height: number;
  sway?: number;
  breath?: number;
  hover?: number;
  phase?: number;
  /** Drop the pale ground ellipse painted under the feet (default on); off for art with pale feet. */
  groundCut?: boolean;
}

export class Actor {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly material: THREE.ShaderMaterial;
  /**
   * Light around the outline so the character stands out from a dark background.
   * The stage sets the colour and strength (0 = none) for the level.
   */
  readonly aura = { color: new THREE.Color("#ffffff"), strength: 0 };
  private readonly rim: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly mesh: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly opts: Required<ActorOptions>;
  /** Tweened by the game. */
  squash = 0;
  lean = 0;
  lift = 0;
  /** Small lean toward the pointer, set every frame by the stage. */
  look = 0;
  /** Sideways knock offset of the body, separate from the root position. */
  shiftX = 0;
  /** Extra head tilt on top of the idle motion, tweened by the game. */
  tilt = 0;
  /** Turn around the vertical axis, in radians (whirlpool, knockback). */
  spin = 0;
  /** 0 to 1: how far the body has sunk into the ground. */
  sink = 0;
  /** 0 to 1: eyes held shut (a witch that lost), on top of the idle blink. */
  shut = 0;
  /** Fast random shake of the body (electric shock, fear), in world units. */
  jitter = 0;
  /** Current height of the smooth hover bob, for UI that floats with the actor (no shake in it). */
  hoverNow = 0;
  private offsetX = 0;
  /** Time of the next blink; set on the first frame, so every actor starts on its own beat. */
  private nextBlink = -1;
  private blinkFrom = -1;
  /** Eyes are known (a cat pose or a friend face): the eyelids may close. */
  private hasEyes = false;

  constructor(texture: THREE.Texture, shadowTex: THREE.Texture, opts: ActorOptions) {
    this.opts = { sway: 0.04, breath: 0.018, hover: 0, phase: Math.random() * 6, groundCut: true, ...opts };
    this.material = new THREE.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      uniforms: {
        map: { value: texture },
        uTime: { value: 0 },
        uSway: { value: this.opts.sway },
        uPhase: { value: this.opts.phase },
        uFlash: { value: 0 },
        uOpacity: { value: 1 },
        uDissolve: { value: 0 },
        uTint: { value: new THREE.Color(1, 1, 1) },
        uEdge: { value: new THREE.Color("#ffd66b") },
        uAlive: { value: 0 },
        uHead: { value: 0 },
        uAspect: { value: 1 },
        uTail: { value: new THREE.Vector2(0, 0) },
        uBlink: { value: 0 },
        uEyeA: { value: new THREE.Vector4() },
        uEyeB: { value: new THREE.Vector4() },
        uLid: { value: new THREE.Color("#452b45") },
        uGlowColor: { value: new THREE.Color(0, 0, 0) },
        uGlow: { value: 0 },
        uClip: { value: 0 },
        uGroundCut: { value: this.opts.groundCut ? 1 : 0 },
      },
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 36, 36).translate(0, 0.5, 0), this.material);
    this.setTexture(texture);
    this.body.add(this.mesh);
    this.root.add(this.body);

    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: shadowTex, color: 0x000000, transparent: true, opacity: 0.42, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.01;
    this.root.add(this.shadow);
    this.mesh.renderOrder = 2;

    // Same deformation and the same sprite uniforms as the body (shared by reference),
    // drawn just before it, and additive so it only ever adds light.
    const u = this.material.uniforms;
    this.rim = new THREE.Mesh(
      paddedQuad(0.3),
      new THREE.ShaderMaterial({
        vertexShader: vertex,
        fragmentShader: rimFragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          map: u.map,
          uTime: u.uTime,
          uSway: u.uSway,
          uPhase: u.uPhase,
          uAlive: u.uAlive,
          uHead: u.uHead,
          uAspect: u.uAspect,
          uTail: u.uTail,
          uOpacity: u.uOpacity,
          uDissolve: u.uDissolve,
          uAuraColor: { value: this.aura.color },
          uAuraStrength: { value: 0 },
          uR1: { value: new THREE.Vector2() },
          uR2: { value: new THREE.Vector2() },
          uR3: { value: new THREE.Vector2() },
        },
      }),
    );
    this.rim.renderOrder = 1;
    this.rim.position.z = -0.01;
    this.rim.visible = false;
    this.body.add(this.rim);
    this.fitAura();
  }

  /** Rim widths: a few percent of the character's height, turned into uv steps of this sprite. */
  private fitAura(): void {
    const h = this.opts.height;
    const w = this.mesh.scale.x;
    this.rim.scale.copy(this.mesh.scale);
    const set = (v: THREE.Vector2, r: number) => v.set((r * h) / w, r);
    const m = this.rim.material.uniforms;
    set(m.uR1.value, 0.022);
    set(m.uR2.value, 0.055);
    set(m.uR3.value, 0.1);
  }

  setTexture(tex: THREE.Texture): void {
    const img = tex.image as { width: number; height: number };
    const h = this.opts.height;
    this.mesh.scale.set((h * img.width) / img.height, h, 1);
    this.material.uniforms.map.value = tex;
    this.material.uniforms.uAspect.value = img.width / img.height;
    // Not built yet while the constructor runs its first setTexture.
    if (this.rim) this.fitAura();
  }

  /** Swap to a measured pose: texture, face and tail positions, alignment. */
  setPose(tex: THREE.Texture, pose: Pose): void {
    this.setTexture(tex);
    const u = this.material.uniforms;
    u.uAlive.value = 1;
    u.uEyeA.value.set(...pose.eyes[0]);
    u.uEyeB.value.set(...pose.eyes[1]);
    this.hasEyes = true;
    u.uTail.value.set(...pose.tail);
    this.offsetX = pose.offsetX * this.opts.height;
  }

  /**
   * A friend only blinks: no tail wave or head tilt (those are cat-only), just
   * the eyelids, painted in the fur colour around the eyes.
   */
  setFace(face: FriendFace): void {
    const u = this.material.uniforms;
    u.uEyeA.value.set(...face.eyes[0]);
    u.uEyeB.value.set(...face.eyes[1]);
    u.uLid.value.set(face.lid);
    this.hasEyes = true;
  }

  /** A blink every few seconds, sometimes twice in a row. Each actor keeps its own random rhythm. */
  private blink(t: number): number {
    if (this.nextBlink < 0) this.nextBlink = t + 0.8 + Math.random() * 3.2;
    if (this.blinkFrom < 0 && t > this.nextBlink) this.blinkFrom = t;
    if (this.blinkFrom < 0) return 0;
    const k = (t - this.blinkFrom) / 0.17;
    if (k >= 1) {
      this.blinkFrom = -1;
      this.nextBlink = t + (Math.random() < 0.2 ? 0.12 : 2 + Math.random() * 3);
      return 0;
    }
    return Math.sin(k * Math.PI);
  }

  get width(): number {
    return this.mesh.scale.x;
  }

  get height(): number {
    return this.opts.height;
  }

  update(t: number): void {
    const o = this.opts;
    this.material.uniforms.uTime.value = t;
    if (this.hasEyes) this.material.uniforms.uBlink.value = Math.max(this.blink(t), this.shut);
    if (this.material.uniforms.uAlive.value > 0) {
      this.material.uniforms.uHead.value = Math.sin(t * 0.9 + o.phase) * 0.03 + Math.sin(t * 0.37) * 0.025 + this.tilt + this.look;
    }
    const breath = Math.sin(t * 2.3 + o.phase) * o.breath;
    const hover = o.hover > 0 ? (Math.sin(t * 1.9 + o.phase) * 0.5 + 0.5) * o.hover : 0;
    this.hoverNow = hover;
    const sy = (1 + breath) * (1 - this.squash);
    const sx = (1 - breath * 0.6) * (1 + this.squash * 0.7);
    this.body.scale.set(sx, sy, 1);
    const jx = this.jitter > 0 ? (Math.random() - 0.5) * this.jitter : 0;
    const jy = this.jitter > 0 ? (Math.random() - 0.5) * this.jitter * 0.5 : 0;
    this.body.position.y = hover + this.lift - this.sink * o.height + jy;
    this.body.position.x = this.shiftX + this.offsetX + jx;
    this.body.rotation.z = this.lean + this.look;
    this.body.rotation.y = this.spin;
    this.material.uniforms.uClip.value = this.sink;
    const air = hover + this.lift;
    const s = this.width * 0.8 * (1 - Math.min(0.5, air * 0.25));
    this.shadow.scale.set(s, s * 0.3, 1);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity =
      0.42 * (1 - Math.min(0.6, air * 0.3)) * this.material.uniforms.uOpacity.value * (1 - this.material.uniforms.uDissolve.value);

    // The aura breathes slowly (about 4.5 s a cycle, ±15%).
    const strength = this.aura.strength * (0.85 + 0.15 * Math.sin(t * 1.4 + o.phase));
    this.rim.material.uniforms.uAuraStrength.value = strength;
    this.rim.visible = strength * this.material.uniforms.uOpacity.value > 0.01;
  }

  set flash(v: number) {
    this.material.uniforms.uFlash.value = v;
  }
  get flash(): number {
    return this.material.uniforms.uFlash.value;
  }
  set opacity(v: number) {
    this.material.uniforms.uOpacity.value = v;
  }
  get opacity(): number {
    return this.material.uniforms.uOpacity.value;
  }
  set glow(v: number) {
    this.material.uniforms.uGlow.value = v;
  }
  get glow(): number {
    return this.material.uniforms.uGlow.value;
  }
  get glowColor(): THREE.Color {
    return this.material.uniforms.uGlowColor.value;
  }
  set dissolve(v: number) {
    this.material.uniforms.uDissolve.value = v;
  }
  get dissolve(): number {
    return this.material.uniforms.uDissolve.value;
  }

  /** True when the ray hits the sprite's quad. */
  hit(ray: THREE.Raycaster): boolean {
    return ray.intersectObject(this.mesh, false).length > 0;
  }

  /** World position of a point on the sprite, u and v from 0 to 1. */
  pointAt(u: number, v: number, out = new THREE.Vector3()): THREE.Vector3 {
    out.set((u - 0.5) * this.width, v * this.height, 0.05);
    return this.body.localToWorld(out);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.shadow.geometry.dispose();
    (this.shadow.material as THREE.Material).dispose();
    this.rim.geometry.dispose();
    this.rim.material.dispose();
  }
}
