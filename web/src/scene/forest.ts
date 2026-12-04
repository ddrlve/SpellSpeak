/**
 * The forest, drawn as vector art (SVG) and rasterised at the screen's own
 * resolution, so it stays sharp on any display. It is split into depth layers
 * (far hills, middle trees, near trees, a real ground plane, front bushes) so
 * camera movement shows true parallax. Shapes come from a seeded random
 * generator: the same forest on every load.
 *
 * Each SVG uses world units in its viewBox: 1 unit = 1 metre in the scene.
 * For standing layers y = H is the ground line.
 */
import * as THREE from "three";

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const f = (n: number) => n.toFixed(3);

interface Pal {
  trunk: string;
  trunkShade: string;
  trunkLight: string;
  leaf: string[];
  bush: string;
}

/** A gently curved trunk with a root flare, shaded on one side. */
function trunk(x: number, ground: number, height: number, w: number, lean: number, p: Pal): string {
  const top = ground - height;
  const wt = w * 0.62;
  const flare = w * 0.75;
  const bend = lean * height;
  const L = `M${f(x - w / 2 - flare)} ${f(ground)} Q${f(x - w / 2)} ${f(ground - w * 0.5)} ${f(x - w / 2)} ${f(ground - w * 1.4)}
    Q${f(x - w / 2 + bend * 0.6)} ${f(ground - height * 0.55)} ${f(x - wt / 2 + bend)} ${f(top)}
    L${f(x + wt / 2 + bend)} ${f(top)}
    Q${f(x + w / 2 + bend * 0.6)} ${f(ground - height * 0.55)} ${f(x + w / 2)} ${f(ground - w * 1.4)}
    Q${f(x + w / 2)} ${f(ground - w * 0.5)} ${f(x + w / 2 + flare)} ${f(ground)} Z`;
  const shade = `M${f(x + w * 0.12)} ${f(ground)} Q${f(x + w * 0.2 + bend * 0.6)} ${f(ground - height * 0.55)} ${f(x + wt * 0.1 + bend)} ${f(top)}
    L${f(x + wt / 2 + bend)} ${f(top)} Q${f(x + w / 2 + bend * 0.6)} ${f(ground - height * 0.55)} ${f(x + w / 2)} ${f(ground - w * 1.4)}
    Q${f(x + w / 2)} ${f(ground - w * 0.5)} ${f(x + w / 2 + flare)} ${f(ground)} Z`;
  const light = `M${f(x - w * 0.36)} ${f(ground - w * 1.2)} Q${f(x - w * 0.36 + bend * 0.6)} ${f(ground - height * 0.55)} ${f(x - wt * 0.3 + bend)} ${f(top + height * 0.1)}`;
  return `<path d="${L}" fill="${p.trunk}"/><path d="${shade}" fill="${p.trunkShade}" opacity="0.55"/>
    <path d="${light}" stroke="${p.trunkLight}" stroke-width="${f(w * 0.08)}" fill="none" stroke-linecap="round" opacity="0.7"/>`;
}

/** A soft canopy cloud: overlapping circles, darker underneath, lit on top. */
function canopy(cx: number, cy: number, r: number, rand: () => number, p: Pal, n = 9): string {
  let out = "";
  const blobs: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand()) * r;
    blobs.push([cx + Math.cos(a) * d * 1.3, cy + Math.sin(a) * d * 0.6, r * (0.45 + rand() * 0.4)]);
  }
  for (const [x, y, rr] of blobs) out += `<circle cx="${f(x)}" cy="${f(y + rr * 0.25)}" r="${f(rr)}" fill="${p.leaf[0]}"/>`;
  for (const [x, y, rr] of blobs) out += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(rr * 0.86)}" fill="${p.leaf[1]}"/>`;
  for (const [x, y, rr] of blobs)
    if (rand() < 0.6) out += `<circle cx="${f(x - rr * 0.25)}" cy="${f(y - rr * 0.3)}" r="${f(rr * 0.45)}" fill="${p.leaf[2]}"/>`;
  return out;
}

function bushRow(W: number, ground: number, height: number, rand: () => number, color: string, light: string, gapCenter = 0): string {
  let out = "";
  for (let x = -1; x < W + 1; x += 0.6 + rand() * 0.9) {
    if (gapCenter > 0 && Math.abs(x - W / 2) < gapCenter) continue;
    const r = height * (0.5 + rand() * 0.7);
    out += `<circle cx="${f(x)}" cy="${f(ground)}" r="${f(r)}" fill="${color}"/>`;
    out += `<circle cx="${f(x - r * 0.25)}" cy="${f(ground - r * 0.35)}" r="${f(r * 0.45)}" fill="${light}" opacity="0.7"/>`;
  }
  return out;
}

function vine(x: number, top: number, len: number, rand: () => number, color: string): string {
  const sway = (rand() - 0.5) * 0.8;
  let out = `<path d="M${f(x)} ${f(top)} Q${f(x + sway)} ${f(top + len * 0.5)} ${f(x + sway * 0.4)} ${f(top + len)}" stroke="${color}" stroke-width="0.05" fill="none"/>`;
  for (let t = 0.15; t < 1; t += 0.12 + rand() * 0.08) {
    const px = x + sway * (2 * t * (1 - t)) * 1.2 + sway * 0.4 * t * t;
    const py = top + len * t;
    const side = rand() < 0.5 ? -1 : 1;
    out += `<ellipse cx="${f(px + side * 0.12)}" cy="${f(py)}" rx="0.14" ry="0.07" transform="rotate(${side * 30} ${f(px)} ${f(py)})" fill="${color}"/>`;
  }
  return out;
}

const svg = (w: number, h: number, body: string, defs = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="PXW" height="PXH" preserveAspectRatio="none"><defs>${defs}</defs>${body}</svg>`;

/*
 * Layer heights follow the camera. The top of the view at a depth d metres
 * from the camera sits near y = 1.7 + 0.2 d in battle and y = 2.3 + 0.27 d on
 * the map, so each canopy band is drawn around that height and always frames
 * the top of the screen.
 */

/** Far hills and distant pale trees (z = -30, about 40 m from the camera). */
function farLayer(): { w: number; h: number; svg: string } {
  const W = 96;
  const H = 15;
  const rand = rng(11);
  const p: Pal = { trunk: "#8cc2b0", trunkShade: "#7cb2a1", trunkLight: "#a6d5c4", leaf: ["#76b09d", "#84bfab", "#9bd0bd"], bush: "#86bda9" };
  let body = `<path d="M0 ${H} L0 ${H - 3} Q12 ${H - 6} 24 ${H - 3.5} T48 ${H - 4.5} T72 ${H - 3} T96 ${H - 5} L96 ${H} Z" fill="#94c8b6"/>`;
  for (let x = 1; x < W; x += 1.8 + rand() * 2) {
    const h = 8 + rand() * 4;
    body += trunk(x, H - 1.5, h, 0.28 + rand() * 0.2, (rand() - 0.5) * 0.04, p);
    body += canopy(x, H - 1.5 - h, 2 + rand() * 1.4, rand, p, 7);
  }
  body += bushRow(W, H - 0.3, 1.3, rand, "#8cc3b0", "#a3d4c2");
  return { w: W, h: H, svg: svg(W, H, body) };
}

/** Middle trees with a canopy band and bushes at their feet (z = -14). */
function midLayer(): { w: number; h: number; svg: string } {
  const W = 60;
  const H = 11;
  const rand = rng(23);
  const p: Pal = { trunk: "#5f9f89", trunkShade: "#4a8571", trunkLight: "#80bca6", leaf: ["#3b7b66", "#4a8e76", "#63aa8f"], bush: "#4b8e73" };
  let body = "";
  for (let x = 0.5; x < W; x += 2.6 + rand() * 2.6) {
    if (Math.abs(x - W / 2) < 2.2) continue;
    body += trunk(x, H, H, 0.45 + rand() * 0.35, (rand() - 0.5) * 0.05, p);
  }
  for (let x = -2; x < W + 2; x += 1.9 + rand() * 1.4) body += canopy(x, 0.6 + rand() * 1.6, 2.1 + rand() * 1.1, rand, p, 8);
  for (let i = 0; i < 12; i++) body += vine(rand() * W, 1.5 + rand(), 2 + rand() * 3, rand, "#3b7b66");
  body += bushRow(W, H, 1.2, rand, "#3f8467", "#5aa483");
  return { w: W, h: H, svg: svg(W, H, body) };
}

/** Big near trunks at the sides, roots, vines and a dark canopy (z = -6). The centre stays open. */
function nearLayer(): { w: number; h: number; svg: string } {
  const W = 40;
  const H = 9;
  const rand = rng(37);
  const p: Pal = { trunk: "#2d6352", trunkShade: "#1e4a3c", trunkLight: "#478a73", leaf: ["#18402f", "#21503f", "#2f6a54"], bush: "#24563f" };
  let body = "";
  // x is in layer units; the layer centre (20) is world x = 0.
  for (const [x, w, lean] of [
    [12.2, 1.5, 0.04],
    [8.6, 1.1, -0.03],
    [27.9, 1.4, -0.04],
    [31.6, 1.0, 0.03],
    [4.5, 1.8, 0.02],
    [35.5, 1.8, -0.02],
  ] as const)
    body += trunk(x, H, H + 0.6, w, lean, p);
  for (let x = -2; x < W + 2; x += 1.6 + rand() * 1.3) {
    const edge = Math.min(1, Math.abs(x - W / 2) / 9);
    body += canopy(x, -0.6 + (1 - edge) * 0.2 + rand() * 1.2, 1.6 + rand() * 0.9 + edge * 0.6, rand, p, 9);
  }
  for (let i = 0; i < 12; i++) {
    const x = rand() < 0.5 ? 2 + rand() * 12 : 26 + rand() * 12;
    body += vine(x, 1.2, 1.5 + rand() * 3, rand, "#2f6d57");
  }
  body += bushRow(W, H, 0.9, rand, "#24563f", "#3c7c60", 8);
  return { w: W, h: H, svg: svg(W, H, body) };
}

/**
 * The ground, seen from above: top of the image is far away, bottom is near
 * the camera. A lit clearing sits where the characters stand.
 */
function groundLayer(): { w: number; h: number; svg: string } {
  const W = 64;
  const H = 48;
  const rand = rng(53);
  const defs = `<linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#8ccab0"/><stop offset="0.45" stop-color="#5fae84"/><stop offset="1" stop-color="#3a8a62"/>
    </linearGradient>
    <radialGradient id="clear" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#8fd3a5" stop-opacity="0.95"/><stop offset="0.7" stop-color="#7cc799" stop-opacity="0.55"/><stop offset="1" stop-color="#7cc799" stop-opacity="0"/>
    </radialGradient>`;
  let body = `<rect width="${W}" height="${H}" fill="url(#g)"/>`;
  for (let i = 0; i < 90; i++) {
    const x = rand() * W;
    const y = 8 + rand() * (H - 8);
    const r = 0.6 + rand() * 2.4;
    body += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(r * 1.6)}" ry="${f(r)}" fill="${rand() < 0.5 ? "#4f9e76" : "#73bf91"}" opacity="0.5"/>`;
  }
  body += `<ellipse cx="${W / 2}" cy="32.5" rx="15" ry="7.5" fill="url(#clear)"/>`;
  for (let i = 0; i < 260; i++) {
    const x = rand() * W;
    const y = 14 + rand() * (H - 14);
    if (Math.abs(x - W / 2) < 9 && Math.abs(y - 32.5) < 4) continue;
    const s = 0.12 + rand() * 0.18;
    body += `<path d="M${f(x - s)} ${f(y)} L${f(x - s * 0.2)} ${f(y - s * 2.2)} L${f(x)} ${f(y)} L${f(x + s * 0.4)} ${f(y - s * 1.8)} L${f(x + s)} ${f(y)} Z" fill="#2f7a55"/>`;
  }
  const blooms = ["#fff6d6", "#ffd36e", "#f7b6c8", "#cfe8ff"];
  for (let i = 0; i < 120; i++) {
    const x = rand() * W;
    const y = 18 + rand() * (H - 18);
    body += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(0.07 + rand() * 0.06)}" fill="${blooms[Math.floor(rand() * blooms.length)]}"/>`;
  }
  for (let i = 0; i < 14; i++) {
    const x = rand() * W;
    const y = 20 + rand() * (H - 20);
    const r = 0.2 + rand() * 0.35;
    if (Math.abs(x - W / 2) < 12 && Math.abs(y - 32.5) < 6) continue;
    body += `<ellipse cx="${f(x)}" cy="${f(y)}" rx="${f(r * 1.4)}" ry="${f(r)}" fill="#7d9a8d"/><ellipse cx="${f(x - r * 0.3)}" cy="${f(y - r * 0.3)}" rx="${f(r * 0.6)}" ry="${f(r * 0.35)}" fill="#a7c2b4"/>`;
  }
  return { w: W, h: H, svg: svg(W, H, body, defs) };
}

/**
 * A bush with fern fronds for a bottom corner, close to the camera. Drawn for
 * the left corner: tall at the outer (left) edge, tapering to nothing before
 * the inner edge so no straight cut ever shows. The right corner is a mirror.
 */
function frontLayer(): { w: number; h: number; svg: string } {
  const W = 12;
  const H = 6;
  const rand = rng(71);
  const dark = "#0f2c22";
  const rim = "#1d4a3a";
  let body = "";
  const fern = (x: number, len: number, ang: number) => {
    const a = (ang * Math.PI) / 180;
    const ex = x + Math.cos(a) * len;
    const ey = H + Math.sin(a) * len;
    const cx = (x + ex) / 2 + Math.sin(a) * 0.5;
    const cy = (H + ey) / 2 - Math.cos(a) * 0.5;
    let out = `<path d="M${f(x)} ${f(H)} Q${f(cx)} ${f(cy)} ${f(ex)} ${f(ey)}" stroke="${dark}" stroke-width="0.13" fill="none" stroke-linecap="round"/>`;
    for (let t = 0.12; t < 0.97; t += 0.075) {
      const u = 1 - t;
      const px = u * u * x + 2 * u * t * cx + t * t * ex;
      const py = u * u * H + 2 * u * t * cy + t * t * ey;
      const dx = 2 * u * (cx - x) + 2 * t * (ex - cx);
      const dy = 2 * u * (cy - H) + 2 * t * (ey - cy);
      const dir = Math.atan2(dy, dx);
      const leaf = 0.85 * (1 - t) + 0.18;
      for (const side of [-1, 1]) {
        const la = dir + side * 1.05;
        const tx = px + Math.cos(la) * leaf;
        const ty = py + Math.sin(la) * leaf;
        out += `<path d="M${f(px)} ${f(py)} Q${f((px + tx) / 2 + Math.cos(dir) * 0.08)} ${f((py + ty) / 2 + Math.sin(dir) * 0.08)} ${f(tx)} ${f(ty)} Q${f((px + tx) / 2 - Math.cos(dir) * 0.04)} ${f((py + ty) / 2 - Math.sin(dir) * 0.04)} ${f(px)} ${f(py)}" fill="${dark}"/>`;
      }
    }
    return out;
  };
  body += fern(1.2, 4.6, -78);
  body += fern(2.4, 4.2, -58);
  body += fern(0.6, 3.6, -102);
  for (let i = 0; i < 14; i++) {
    const x = rand() * 7;
    const taper = 1 - x / 8;
    const r = (0.7 + rand() * 0.9) * taper + 0.25;
    body += `<circle cx="${f(x)}" cy="${f(H + 0.35 - taper * 1.6 + r * 0.4)}" r="${f(r)}" fill="${dark}"/>`;
    if (rand() < 0.6)
      body += `<path d="M${f(x - r * 0.7)} ${f(H + 0.35 - taper * 1.6 + r * 0.4 - r * 0.55)} A${f(r)} ${f(r)} 0 0 1 ${f(x + r * 0.2)} ${f(H + 0.35 - taper * 1.6 + r * 0.4 - r * 0.98)}" stroke="${rim}" stroke-width="0.07" fill="none"/>`;
  }
  body += fern(4.2, 3.0, -48);
  return { w: W, h: H, svg: svg(W, H, body) };
}

/** Rasterise an SVG layer at a pixel width that fits the screen and the GPU. */
async function rasterise(layer: { w: number; h: number; svg: string }, pxPerUnit: number, maxSize: number): Promise<THREE.CanvasTexture> {
  const scale = Math.min(pxPerUnit, maxSize / layer.w, maxSize / layer.h);
  const pw = Math.round(layer.w * scale);
  const ph = Math.round(layer.h * scale);
  const url = URL.createObjectURL(new Blob([layer.svg.replace("PXW", String(pw)).replace("PXH", String(ph))], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = pw;
    c.height = ph;
    c.getContext("2d")!.drawImage(img, 0, 0, pw, ph);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface Forest {
  group: THREE.Group;
  /** Materials tinted by the chapter mood. */
  tinted: THREE.MeshBasicMaterial[];
  /** Front bushes, tinted darker than the rest. */
  front: THREE.MeshBasicMaterial[];
  sky: THREE.ShaderMaterial;
}

export async function buildForest(renderer: THREE.WebGLRenderer): Promise<Forest> {
  const maxTex = Math.min(4096, renderer.capabilities.maxTextureSize);
  const density = Math.min(1.25, Math.max(0.6, (window.innerWidth * Math.min(window.devicePixelRatio, 2)) / 1920));
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const group = new THREE.Group();
  const tinted: THREE.MeshBasicMaterial[] = [];
  const front: THREE.MeshBasicMaterial[] = [];

  const sky = new THREE.ShaderMaterial({
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color("#2f6f66") },
      uHorizon: { value: new THREE.Color("#d9f2e4") },
      uSun: { value: new THREE.Color("#fff3c4") },
    },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uHorizon, uSun;
      varying vec2 vUv;
      void main() {
        vec3 c = mix(uHorizon, uTop, smoothstep(0.38, 0.95, vUv.y));
        float sun = exp(-pow(distance(vUv * vec2(1.6, 1.0), vec2(0.8, 0.5)) * 3.2, 2.0));
        gl_FragColor = vec4(min(c + uSun * sun * 0.35, vec3(0.97)), 1.0);
      }`,
  });
  const skyMesh = new THREE.Mesh(new THREE.PlaneGeometry(260, 90), sky);
  skyMesh.position.set(0, 20, -60);
  skyMesh.renderOrder = -20;
  group.add(skyMesh);

  const [far, mid, near, ground, frontTex] = await Promise.all([
    rasterise(farLayer(), 34 * density, maxTex),
    rasterise(midLayer(), 60 * density, maxTex),
    rasterise(nearLayer(), 100 * density, maxTex),
    rasterise(groundLayer(), 64 * density, maxTex),
    rasterise(frontLayer(), 150 * density, maxTex),
  ]);
  ground.anisotropy = aniso;

  const standing = (tex: THREE.Texture, w: number, h: number, z: number, order: number) => {
    const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h).translate(0, h / 2 - 0.25, 0), m);
    mesh.position.z = z;
    mesh.renderOrder = order;
    tinted.push(m);
    group.add(mesh);
  };
  standing(far, 96, 15, -30, -15);
  standing(mid, 60, 11, -14, -14);
  standing(near, 40, 9, -6, -12);

  const gm = new THREE.MeshBasicMaterial({ map: ground, depthWrite: false });
  const g = new THREE.Mesh(new THREE.PlaneGeometry(64, 48), gm);
  g.rotation.x = -Math.PI / 2;
  g.position.set(0, 0, -12);
  g.renderOrder = -13;
  tinted.push(gm);
  group.add(g);

  for (const side of [-1, 1]) {
    const m = new THREE.MeshBasicMaterial({ map: frontTex, transparent: true, depthWrite: false, fog: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(12, 6).translate(6, 3, 0), m);
    mesh.scale.x = side;
    mesh.userData.front = side;
    mesh.renderOrder = 9;
    front.push(m);
    group.add(mesh);
  }
  return { group, tinted, front, sky };
}
