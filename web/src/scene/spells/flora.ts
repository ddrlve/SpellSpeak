/** Flowers and leaves that open on the roots of Roots Bind and Roots Lift. */
import gsap from "gsap";
import * as THREE from "three";
import { rand, type Root } from "./kit";
import { type ArtName, type Pic, place } from "./pictures";
import type { Scope } from "./scope";

const FLOWERS: ArtName[] = ["umum/bunga_pink", "umum/bunga_kuning", "umum/bunga_ungu"];

const flower = (i: number) => FLOWERS[i % FLOWERS.length];

interface Swaying {
  pic: Pic;
  base: number;
  phase: number;
  amount: number;
}

function open(p: Pic, delay = 0): void {
  gsap.to(p.scale, { x: 1, y: 1, z: 1, duration: 0.4, delay, ease: "back.out(2.5)", overwrite: true });
}

function close(p: Pic, delay = 0): Promise<void> {
  return new Promise((done) => void gsap.to(p.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.25, delay, ease: "power2.in", overwrite: true, onComplete: done }));
}

function sway(fx: Scope, items: Swaying[]): () => void {
  return fx.tick((t) => items.forEach((it) => (it.pic.turn = it.base + Math.sin(t * 2.2 + it.phase) * it.amount)));
}

/**
 * Leaves and flowers along a root (`path` is the root's curve). Each opens
 * when the root grows past it and closes when it shrinks back. Only spots
 * with z >= `frontZ` are used, so none cover what the root wraps around.
 * Returns a function that removes them.
 */
export function bloomOnRoot(fx: Scope, root: Root, path: THREE.Vector3[], size: number, o: { flowers: number; leaves: number; frontZ: number }): () => void {
  const curve = new THREE.CatmullRomCurve3(path);
  const spots: number[] = [];
  for (let u = 0.2; u <= 0.95; u += 0.025) if (curve.getPointAt(u).z >= o.frontZ) spots.push(u);
  spots.sort(() => Math.random() - 0.5);
  const taken: number[] = [];
  const pick = (min: number) => {
    const u = spots.find((s) => s >= min && taken.every((t) => Math.abs(t - s) > 0.12));
    if (u !== undefined) taken.push(u);
    return u;
  };
  const buds: (Swaying & { at: number; open: boolean })[] = [];
  const tangent = new THREE.Vector3();
  for (let i = 0; i < o.leaves; i++) {
    const u = pick(0.2);
    if (u === undefined) break;
    // Out of the side of the root, alternating sides; the leaf picture points up.
    curve.getTangentAt(u, tangent);
    const side = i % 2 ? 1 : -1;
    const out = Math.atan2(tangent.x * side, -tangent.y * side);
    const pic = place(fx, "umum/daun", curve.getPointAt(u).add(new THREE.Vector3(0, 0, 0.08)), size * 0.85, [0.5, 0.03], 7);
    buds.push({ pic, at: u, open: false, base: out - Math.PI / 2 + rand(-0.3, 0.3), phase: rand(0, 6), amount: 0.12 });
  }
  for (let i = 0; i < o.flowers; i++) {
    const u = pick(0.45);
    if (u === undefined) break;
    const pic = place(fx, flower(Math.floor(rand(0, FLOWERS.length))), curve.getPointAt(u).add(new THREE.Vector3(0, 0, 0.12)), size, [0.5, 0.5], 8);
    buds.push({ pic, at: u, open: false, base: rand(-0.5, 0.5), phase: rand(0, 6), amount: 0.15 });
  }
  buds.forEach((b) => b.pic.scale.setScalar(0.001));
  const offSway = sway(fx, buds);
  const offGrow = fx.tick(() => {
    for (const b of buds) {
      const want = root.grow >= b.at;
      if (want === b.open) continue;
      b.open = want;
      if (want) open(b.pic);
      else void close(b.pic);
    }
  });
  return () => {
    offSway();
    offGrow();
    buds.forEach((b) => fx.drop(b.pic));
  };
}

/** Small plants (two leaves and a flower) on the ground, spread across `center` ± `spread`. */
export function plants(fx: Scope, center: THREE.Vector3, spread: number, count: number, size: number): { open(): void; close(): Promise<void> } {
  const all: Pic[][] = [];
  const swaying: Swaying[] = [];
  const first = Math.floor(rand(0, FLOWERS.length));
  for (let i = 0; i < count; i++) {
    const k = count === 1 ? 0.5 : i / (count - 1);
    const s = size * rand(0.85, 1.15);
    const at = new THREE.Vector3(center.x + (k * 2 - 1) * spread + rand(-0.08, 0.08), 0, center.z + rand(0.35, 0.65));
    const left = place(fx, "umum/daun", at, s * 0.75, [0.5, 0.03], 7);
    const right = place(fx, "umum/daun", at, s * 0.75, [0.5, 0.03], 7);
    const top = place(fx, flower(first + i), at.clone().setY(s * 0.55), s, [0.5, 0.5], 8);
    const phase = rand(0, 6);
    swaying.push({ pic: left, base: 0.75, phase, amount: 0.08 }, { pic: right, base: -0.75, phase, amount: 0.08 }, { pic: top, base: rand(-0.4, 0.4), phase, amount: 0.12 });
    const parts = [left, right, top];
    parts.forEach((p) => p.scale.setScalar(0.001));
    all.push(parts);
  }
  const off = sway(fx, swaying);
  return {
    open() {
      all.forEach(([left, right, top], i) => {
        open(left, i * 0.07);
        open(right, i * 0.07 + 0.04);
        open(top, i * 0.07 + 0.15);
      });
    },
    async close() {
      await Promise.all(all.flatMap((parts, i) => parts.map((p) => close(p, i * 0.04))));
      off();
      all.flat().forEach((p) => fx.drop(p));
    },
  };
}
