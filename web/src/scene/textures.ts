/** Textures drawn in code, so the scene needs no extra art files. */
import * as THREE from "three";

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

function toTexture(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Soft white dot, for glows, orbs and shadows. */
export function radialGlow(size = 128): THREE.CanvasTexture {
  const [c, g] = canvas(size, size);
  const r = size / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.25, "rgba(255,255,255,0.65)");
  grad.addColorStop(0.6, "rgba(255,255,255,0.15)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return toTexture(c, false);
}

/** Seeded random, so foliage looks the same on every load. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Dark leaf cluster used as a foreground frame. Drawn hanging from the top edge. */
export function foliage(seed: number, color = "#06170f"): THREE.CanvasTexture {
  const [c, g] = canvas(1024, 512);
  const rand = rng(seed);
  g.fillStyle = color;
  // Slightly out of focus, like foliage close to the camera.
  g.filter = "blur(3px)";
  for (let i = 0; i < 46; i++) {
    const x = rand() * 1024;
    const y = Math.pow(rand(), 2.2) * 300;
    const len = 40 + rand() * 100;
    const wid = len * (0.28 + rand() * 0.18);
    g.save();
    g.translate(x, y);
    g.rotate((rand() - 0.5) * 2.4 + Math.PI / 2);
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(wid, len * 0.45, 0, len);
    g.quadraticCurveTo(-wid, len * 0.45, 0, 0);
    g.fill();
    g.restore();
  }
  g.fillRect(0, 0, 1024, 20);
  return toTexture(c);
}

/** Vertical light shaft: bright in the middle, fading at the sides and bottom. */
export function lightShaft(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 256);
  const h = g.createLinearGradient(0, 0, 64, 0);
  h.addColorStop(0, "rgba(255,255,255,0)");
  h.addColorStop(0.5, "rgba(255,255,255,1)");
  h.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = h;
  g.fillRect(0, 0, 64, 256);
  g.globalCompositeOperation = "destination-in";
  const v = g.createLinearGradient(0, 0, 0, 256);
  v.addColorStop(0, "rgba(0,0,0,1)");
  v.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = v;
  g.fillRect(0, 0, 64, 256);
  return toTexture(c, false);
}
