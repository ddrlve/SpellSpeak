/**
 * Building blocks for the spell effects, all made in code: lightning ribbons,
 * rocks, growing roots, ice shards, a whirlpool, a flame dome, wind swooshes
 * and a sun. Every object here is disposable with disposeTree().
 */
import * as THREE from "three";

export const ELEMENT_COLOR = {
  fire: new THREE.Color("#ff7a2e"),
  sun: new THREE.Color("#ffd36e"),
  thunder: new THREE.Color("#b48cff"),
  earth: new THREE.Color("#c99a5e"),
  roots: new THREE.Color("#8fd06b"),
  water: new THREE.Color("#4fc3ff"),
  wind: new THREE.Color("#c4f7e8"),
} as const;

export const ICE = new THREE.Color("#9fe4ff");
export const WHITE = new THREE.Color("#ffffff");

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** Removes an object from its parent and frees its geometry and materials. */
export function disposeTree(o: THREE.Object3D): void {
  o.removeFromParent();
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    m.geometry?.dispose();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    mats.forEach((x) => x.dispose());
  });
}

/**
 * A flat strip along a polyline in the XY plane (the camera looks down -Z),
 * with uv.x running 0 to 1 along the length. Width tapers to the tip when asked.
 */
export function ribbon(points: THREE.Vector3[], width: number, taper = 0): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const n = points.length;
  let total = 0;
  const lens = [0];
  for (let i = 1; i < n; i++) lens.push((total += points[i].distanceTo(points[i - 1])));
  for (let i = 0; i < n; i++) {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(n - 1, i + 1)];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    const k = lens[i] / (total || 1);
    const w = (width / 2) * (1 - taper * k);
    const nx = (-dy / l) * w;
    const ny = (dx / l) * w;
    const p = points[i];
    pos.push(p.x + nx, p.y + ny, p.z, p.x - nx, p.y - ny, p.z);
    uv.push(k, 0, k, 1);
    if (i < n - 1) {
      const j = i * 2;
      idx.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Jagged path between two points, by midpoint displacement. */
export function boltPath(from: THREE.Vector3, to: THREE.Vector3, jag = 0.5, depth = 5): THREE.Vector3[] {
  let pts = [from.clone(), to.clone()];
  let amt = jag;
  for (let d = 0; d < depth; d++) {
    const next: THREE.Vector3[] = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const mid = a.clone().lerp(b, 0.5);
      const dir = b.clone().sub(a);
      const side = new THREE.Vector3(-dir.y, dir.x, 0).normalize();
      mid.addScaledVector(side, rand(-amt, amt));
      next.push(mid, b);
    }
    pts = next;
    amt *= 0.55;
  }
  return pts;
}

const additive = (color: THREE.Color, opacity = 1) =>
  new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide });

/** A lightning bolt: a wide coloured glow with a thin white core, plus side forks. */
export function bolt(from: THREE.Vector3, to: THREE.Vector3, color: THREE.Color, width = 0.16, forks = 2): THREE.Group {
  const g = new THREE.Group();
  const path = boltPath(from, to, from.distanceTo(to) * 0.12);
  g.add(new THREE.Mesh(ribbon(path, width * 2.6), additive(color.clone().multiplyScalar(1.6), 0.55)));
  g.add(new THREE.Mesh(ribbon(path, width * 0.7), additive(WHITE.clone().multiplyScalar(2.2))));
  for (let f = 0; f < forks; f++) {
    const start = path[Math.floor(rand(0.2, 0.7) * path.length)];
    const end = start.clone().add(new THREE.Vector3(rand(-1, 1), rand(-1.4, -0.4), 0).multiplyScalar(from.distanceTo(to) * 0.25));
    const fp = boltPath(start, end, 0.18, 4);
    g.add(new THREE.Mesh(ribbon(fp, width * 0.9, 0.9), additive(color.clone().multiplyScalar(1.4), 0.7)));
  }
  g.renderOrder = 8;
  g.children.forEach((c) => (c.renderOrder = 8));
  return g;
}

/** Low poly rock with flat shading; needs the scene lights. */
export function rock(radius: number, color = "#8c7a66"): THREE.Mesh {
  const geo = new THREE.DodecahedronGeometry(radius, 0);
  const p = geo.attributes.position;
  // Same corner, same push: neighbouring faces share their jittered vertices.
  const jitter = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!jitter.has(key)) jitter.set(key, rand(0.78, 1.15));
    const k = jitter.get(key)!;
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.85, p.getZ(i) * k);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.95, flatShading: true }));
  m.renderOrder = 3;
  return m;
}

/** A rectangular stone block for the wall. */
export function block(w: number, h: number, d: number): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d, 2, 2, 1);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + rand(-0.03, 0.03), p.getY(i) + rand(-0.03, 0.03), p.getZ(i));
  geo.computeVertexNormals();
  const shade = rand(0.85, 1.05);
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: new THREE.Color("#a89679").multiplyScalar(shade), roughness: 1, flatShading: true }));
  m.renderOrder = 3;
  return m;
}

/**
 * A root that can grow: a tapered tube along a curve. Set grow (0 to 1) to
 * reveal it from the base to the tip.
 */
export class Root {
  readonly mesh: THREE.Mesh<THREE.TubeGeometry, THREE.MeshStandardMaterial>;
  private readonly full: number;

  constructor(points: THREE.Vector3[], radius: number, color = "#6b4a2e") {
    const curve = new THREE.CatmullRomCurve3(points);
    const seg = 48;
    const radial = 6;
    const geo = new THREE.TubeGeometry(curve, seg, radius, radial, false);
    const p = geo.attributes.position;
    const c = new THREE.Vector3();
    const v = new THREE.Vector3();
    for (let k = 0; k < p.count; k++) {
      const i = Math.floor(k / (radial + 1));
      curve.getPointAt(i / seg, c);
      v.fromBufferAttribute(p, k).sub(c).multiplyScalar(1 - 0.85 * (i / seg));
      p.setXYZ(k, c.x + v.x, c.y + v.y, c.z + v.z);
    }
    geo.computeVertexNormals();
    this.mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true }));
    this.mesh.renderOrder = 3;
    this.full = geo.index!.count;
    this.grow = 0;
  }

  set grow(v: number) {
    // Indices run ring by ring, so a partial range draws the root from the base.
    const n = Math.floor((THREE.MathUtils.clamp(v, 0, 1) * this.full) / 6) * 6;
    this.mesh.geometry.setDrawRange(0, n);
    this.mesh.visible = n > 0;
    this.growValue = v;
  }
  get grow(): number {
    return this.growValue;
  }
  private growValue = 0;
}

/** A curling path from the ground up and around a point, for roots. */
export function curlPath(base: THREE.Vector3, height: number, turns: number, radius: number, phase: number): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  const n = 10;
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    const a = phase + k * turns * Math.PI * 2;
    const r = radius * (1 - 0.35 * k) + (i === 0 ? radius * 0.5 : 0);
    pts.push(new THREE.Vector3(base.x + Math.cos(a) * r, base.y - 0.15 + k * height, base.z + Math.sin(a) * r * 0.6));
  }
  return pts;
}

/** An elongated crystal of ice that glows a little under bloom. */
export function iceShard(size = 0.2): THREE.Mesh {
  const geo = new THREE.OctahedronGeometry(size, 0);
  geo.scale(2.6, 0.7, 0.7);
  const m = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: "#d8f6ff", emissive: ICE, emissiveIntensity: 0.9, roughness: 0.15, metalness: 0.1, flatShading: true, transparent: true }),
  );
  m.renderOrder = 7;
  return m;
}

/** Sprite with a picture texture (fireball and similar), drawn above the scene. */
export function picture(tex: THREE.Texture, height: number): THREE.Sprite {
  const img = tex.image as { width: number; height: number };
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set((height * img.width) / img.height, height, 1);
  s.renderOrder = 7;
  return s;
}

/** Glow sprite, additive. */
export function glowSprite(glow: THREE.Texture, color: THREE.Color, size: number, opacity = 1): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
  s.scale.setScalar(size);
  s.renderOrder = 6;
  return s;
}

const flatVertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/** Swirling water on the ground; uAmt opens it from the centre. */
export function vortex(): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uAmt: { value: 0 }, uColor: { value: ELEMENT_COLOR.water.clone() } },
    vertexShader: flatVertex,
    fragmentShader: /* glsl */ `
      uniform float uTime, uAmt;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float a = atan(p.y, p.x);
        float arms = 0.5 + 0.5 * sin(a * 4.0 + log(r + 0.04) * 9.0 + uTime * 7.0);
        float body = smoothstep(uAmt, uAmt * 0.6, r) * smoothstep(0.0, 0.25, r);
        float rim = smoothstep(0.05, 0.0, abs(r - uAmt * 0.92));
        float k = (pow(arms, 3.0) * 0.9 + 0.25) * body + rim * 0.8;
        vec3 col = mix(uColor, vec3(0.9, 1.0, 1.0), pow(arms, 6.0) * 0.6);
        gl_FragColor = vec4(col * k * 1.4, k);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 1;
  return mesh;
}

/** A dome of flames that rises from the ground; uAmt is its height (0 to 1). */
export function flameDome(): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uAmt: { value: 0 }, uHit: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vRim;
      void main() {
        vUv = uv;
        vec3 n = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vRim = 1.0 - abs(dot(n, normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uAmt, uHit;
      varying vec2 vUv;
      varying float vRim;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
      }
      void main() {
        // A hemisphere's uv.y is 0.5 at the ground and 1 at the top: h is the height from 0 to 1.
        float h = (vUv.y - 0.5) * 2.0;
        float n = noise(vec2(vUv.x * 18.0, h * 6.0 - uTime * 3.2)) * 0.6 + noise(vec2(vUv.x * 40.0, h * 12.0 - uTime * 5.0)) * 0.4;
        float front = uAmt * 1.15 - 0.1 + (n - 0.5) * 0.2;
        if (h > front || uAmt <= 0.0) discard;
        float lick = smoothstep(front - 0.25, front, h);
        float k = (0.2 + vRim * 0.9) * (0.55 + n * 0.8) + lick * 0.7 + uHit * 0.6;
        vec3 col = mix(vec3(1.0, 0.35, 0.08), vec3(1.0, 0.85, 0.35), clamp(n * vRim + lick * 0.5, 0.0, 1.0));
        gl_FragColor = vec4(col * k * 1.6, k * 0.85);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), m);
  mesh.renderOrder = 6;
  return mesh;
}

/**
 * A swoosh of wind along a curve: a bright window slides from start to end
 * as uHead goes from 0 to 1.6.
 */
export function swoosh(points: THREE.Vector3[], width: number, color: THREE.Color): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const curve = new THREE.CatmullRomCurve3(points);
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uHead: { value: 0 }, uColor: { value: color.clone() }, uAlpha: { value: 1 } },
    vertexShader: flatVertex,
    fragmentShader: /* glsl */ `
      uniform float uHead, uAlpha;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float d = uHead - vUv.x;
        float trail = smoothstep(0.55, 0.0, d) * step(0.0, d);
        float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
        float k = trail * pow(across, 1.5) * uAlpha;
        gl_FragColor = vec4(uColor * k * 1.5, k);
      }`,
  });
  const mesh = new THREE.Mesh(ribbon(curve.getPoints(40), width, 0.6), m);
  mesh.renderOrder = 8;
  return mesh;
}

/** The sun: a warm disc with slowly turning rays. uAmt fades it in. */
export function sunDisc(): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uAmt: { value: 0 } },
    vertexShader: flatVertex,
    fragmentShader: /* glsl */ `
      uniform float uTime, uAmt;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float a = atan(p.y, p.x);
        float disc = smoothstep(0.3, 0.27, r);
        float halo = pow(smoothstep(1.0, 0.25, r), 2.0) * 0.5;
        float rays = pow(0.5 + 0.5 * sin(a * 12.0 + uTime * 0.6), 6.0) * smoothstep(1.0, 0.3, r) * smoothstep(0.25, 0.4, r);
        float k = (disc * 1.2 + halo + rays * 0.8) * uAmt;
        vec3 col = mix(vec3(1.0, 0.72, 0.3), vec3(1.0, 0.97, 0.8), disc);
        gl_FragColor = vec4(col * k * 1.5, k);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
  mesh.renderOrder = 4;
  return mesh;
}

export { rand };
