/** Light and particle effects: fireflies, a particle pool, the magic ring, spell orbs. */
import * as THREE from "three";

/** CPU particle pool drawn as additive points. Sizes are in world units;
 * uScale converts them to pixels (viewport height / (2 tan(fov / 2))). */
export class Particles {
  readonly points: THREE.Points;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly size: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly baseSize: Float32Array;
  private readonly gravity: Float32Array;
  private next = 0;
  private readonly max: number;

  constructor(max: number, glow: THREE.Texture) {
    this.max = max;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.baseSize = new Float32Array(max);
    this.gravity = new Float32Array(max);
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute("aColor", new THREE.BufferAttribute(this.col, 4));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { map: { value: glow }, uScale: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec4 aColor;
        attribute float aSize;
        uniform float uScale;
        varying vec4 vColor;
        void main() {
          vColor = aColor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uScale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        varying vec4 vColor;
        void main() {
          float a = texture2D(map, gl_PointCoord).a;
          gl_FragColor = vec4(vColor.rgb * a * vColor.a, a * vColor.a);
        }`,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  set scale(v: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = v;
  }

  emit(p: THREE.Vector3, v: THREE.Vector3, color: THREE.Color, size: number, life: number, gravity = 0): void {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([v.x, v.y, v.z], i * 3);
    this.col.set([color.r, color.g, color.b, 1], i * 4);
    this.baseSize[i] = size;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.gravity[i] = gravity;
  }

  burst(at: THREE.Vector3, color: THREE.Color, count: number, speed: number, size = 0.22): void {
    const v = new THREE.Vector3();
    for (let k = 0; k < count; k++) {
      v.set(Math.random() - 0.5, Math.random() - 0.3, (Math.random() - 0.5) * 0.4).normalize().multiplyScalar(speed * (0.4 + Math.random()));
      this.emit(at, v, color, size * (0.5 + Math.random()), 0.5 + Math.random() * 0.6, -2.2);
    }
  }

  update(dt: number): void {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) {
        this.size[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.maxLife[i]);
      this.vel[i * 3 + 1] += this.gravity[i] * dt;
      this.vel[i * 3] *= 1 - 1.6 * dt;
      this.vel[i * 3 + 2] *= 1 - 1.6 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.col[i * 4 + 3] = k;
      this.size[i] = this.baseSize[i] * (0.35 + 0.65 * k);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aColor.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
  }
}

/** Fireflies drifting through the forest, animated fully on the GPU. */
export function fireflies(count: number, glow: THREE.Texture, box: THREE.Vector3): THREE.Points {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * box.x;
    pos[i * 3 + 1] = Math.random() * box.y;
    pos[i * 3 + 2] = (Math.random() - 0.5) * box.z;
    seed[i] = Math.random() * 100;
  }
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      map: { value: glow },
      uTime: { value: 0 },
      uScale: { value: 1 },
      uColor: { value: new THREE.Color("#e9ff9a") },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime;
      uniform float uScale;
      varying float vTwinkle;
      void main() {
        vec3 p = position;
        float t = uTime * 0.35 + aSeed;
        p.x += sin(t * 1.3) * 0.6 + sin(t * 0.7) * 0.4;
        p.y += sin(t * 1.1 + aSeed) * 0.35;
        p.z += cos(t * 0.9) * 0.3;
        vTwinkle = pow(0.5 + 0.5 * sin(uTime * (1.5 + fract(aSeed) * 2.0) + aSeed * 7.0), 3.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (0.05 + 0.09 * vTwinkle) * uScale / -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform vec3 uColor;
      varying float vTwinkle;
      void main() {
        float a = texture2D(map, gl_PointCoord).a * (0.25 + 0.75 * vTwinkle);
        gl_FragColor = vec4(uColor * a * 1.6, a);
      }`,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  p.renderOrder = 4;
  return p;
}

/** Rune circle on the ground under the wizard. Glows with the mic level. */
export function magicRing(): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOn: { value: 0 },
      uLevel: { value: 0 },
      uColor: { value: new THREE.Color("#ffcf5a") },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uOn, uLevel;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float a = atan(p.y, p.x);
        float outer = smoothstep(0.035, 0.0, abs(r - 0.86));
        float inner = smoothstep(0.025, 0.0, abs(r - 0.62));
        float ticks = step(0.86, fract((a + uTime * 0.35) * 6.0 / 3.14159)) * smoothstep(0.1, 0.0, abs(r - 0.74));
        float star = smoothstep(0.02, 0.0, abs(r - 0.62 * (0.82 + 0.18 * cos(5.0 * (a - uTime * 0.2)))));
        float glow = smoothstep(1.0, 0.0, r) * 0.25 * (0.4 + uLevel);
        float k = (outer + inner + ticks * 0.9 + star * 0.6 + glow) * uOn * (0.55 + 0.9 * uLevel);
        gl_FragColor = vec4(uColor * k * 1.5, k);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 1;
  return mesh;
}

/** Glowing orb sprite for a cast spell. */
export function orb(glow: THREE.Texture, color: THREE.Color): THREE.Sprite {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glow, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
  );
  s.renderOrder = 6;
  return s;
}
