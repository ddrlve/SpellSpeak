/**
 * Defense spells. The shield grows with every word read clearly (charge), so
 * the player watches it being built while reading. When the reading ends the
 * ghoul fires its ice shards; the shield stops as many as the reading earned.
 */
import gsap from "gsap";
import * as THREE from "three";
import type { SpellId } from "../../game/spells";
import { block, curlPath, ELEMENT_COLOR, flameDome, ICE, rand, Root, swoosh, WHITE } from "./kit";
import type { Scope } from "./scope";

export interface Shield {
  /** Share of the shield built so far, 0 to 1. */
  charge(f: number): void;
  /** x where a blocked shard stops (shards fly right to left). */
  stopX(): number;
  /** What happens to a shard that the shield stops. Resolves when it is gone. */
  block(shard: THREE.Mesh): Promise<void>;
  dismiss(): Promise<void>;
}

const STEAM = new THREE.Color("#eaf6ff");

function shatter(fx: Scope, shard: THREE.Mesh): void {
  fx.host.particles.burst(shard.position, ICE, 18, 3, 0.16);
  fx.host.particles.burst(shard.position, WHITE, 8, 2, 0.1);
  fx.drop(shard);
}

function stonesWall(fx: Scope): Shield {
  const h = fx.host;
  const cat = h.cat.root.position;
  const x = cat.x + 1.9 * h.cat.root.scale.x;
  const s = h.cat.root.scale.x;
  const layout = [
    { dx: -0.55, y: 0, w: 0.6, hgt: 0.62 },
    { dx: 0.08, y: 0, w: 0.66, hgt: 0.66 },
    { dx: 0.7, y: 0, w: 0.56, hgt: 0.6 },
    { dx: -0.25, y: 0.64, w: 0.62, hgt: 0.58 },
    { dx: 0.4, y: 0.66, w: 0.6, hgt: 0.56 },
    { dx: 0.08, y: 1.24, w: 0.56, hgt: 0.5 },
  ];
  // The wall stands across the path, turned so its face shows.
  const wall = fx.add(new THREE.Group());
  wall.position.set(x, 0, cat.z + 0.4);
  wall.rotation.y = -0.6;
  wall.scale.setScalar(s);
  const blocks = layout.map((b) => {
    const m = block(b.w, b.hgt, 0.42);
    m.geometry.translate(0, b.hgt / 2, 0);
    m.position.set(b.dx, b.y, rand(-0.04, 0.04));
    m.rotation.z = rand(-0.05, 0.05);
    m.scale.set(1, 0.001, 1);
    m.visible = false;
    wall.add(m);
    return { m, up: false };
  });
  let level = 0;
  return {
    charge(f) {
      level = f;
      blocks.forEach((b, i) => {
        const want = f > i / blocks.length + 0.01;
        if (want === b.up) return;
        b.up = want;
        b.m.visible = true;
        gsap.to(b.m.scale, { y: want ? 1 : 0.001, duration: want ? 0.45 : 0.25, ease: want ? "back.out(2.2)" : "power2.in" });
        if (want) {
          const p = b.m.getWorldPosition(new THREE.Vector3());
          h.particles.burst(p.setY(0.15), ELEMENT_COLOR.earth, 12, 1.6, 0.2);
          h.shake(0.03);
        }
      });
    },
    stopX: () => x + 0.35 * s,
    async block(shard) {
      shatter(fx, shard);
      h.shake(0.05);
      gsap.fromTo(wall.position, { x: x - 0.08 }, { x, duration: 0.4, ease: "elastic.out(1, 0.3)" });
    },
    async dismiss() {
      blocks.forEach((b, i) => gsap.to(b.m.position, { y: "-=1.8", duration: 0.6, delay: 0.3 + i * 0.05, ease: "power2.in" }));
      if (level > 0) h.particles.burst(new THREE.Vector3(x, 0.3, cat.z + 0.4), ELEMENT_COLOR.earth, 30, 2.2, 0.26);
      await fx.wait(1.1);
      fx.drop(wall);
    },
  };
}

function windGust(fx: Scope): Shield {
  const h = fx.host;
  const center = () => h.cat.pointAt(0.55, 0.45);
  let level = 0;
  let last = 0;
  const off = fx.tick((t) => {
    if (level <= 0.02 || t - last < 0.32 - level * 0.2) return;
    last = t;
    // A loop of wind around the wizard, wider as the spell grows.
    const c = center();
    const r = 1 + level * 0.6;
    const a0 = rand(0, Math.PI * 2);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const a = a0 + (i / 8) * Math.PI * 1.5;
      pts.push(new THREE.Vector3(c.x + Math.cos(a) * r * 0.8, c.y + Math.sin(a) * r * 0.9 + i * 0.05, c.z + 0.6));
    }
    const s = fx.add(swoosh(pts, 0.1 + level * 0.1, ELEMENT_COLOR.wind));
    s.material.uniforms.uAlpha.value = 0.4 + level * 0.6;
    gsap.to(s.material.uniforms.uHead, { value: 1.6, duration: 0.6, ease: "none", onComplete: () => fx.drop(s) });
    if (Math.random() < level) h.particles.emit(pts[4], new THREE.Vector3(rand(-1, 1), rand(0.5, 1.5), 0), ELEMENT_COLOR.roots, 0.09, 0.6);
  });
  return {
    charge(f) {
      level = f;
    },
    stopX: () => center().x + 1.3,
    async block(shard) {
      // Deflected: the wind throws the shard up and away, spinning.
      const p = shard.position;
      gsap.to(shard.rotation, { z: `+=${rand(4, 8)}`, duration: 0.6, ease: "power1.out" });
      await new Promise<void>((r) =>
        gsap.to(p, { x: p.x + rand(0.8, 1.8), y: p.y + rand(2.2, 3.4), duration: 0.6, ease: "power2.out", onComplete: r }),
      );
      h.particles.burst(p, ICE, 8, 1.4, 0.12);
      fx.drop(shard);
    },
    async dismiss() {
      level = 0;
      await fx.wait(0.6);
      off();
    },
  };
}

function rootsLift(fx: Scope): Shield {
  const h = fx.host;
  const base = h.cat.root.position.clone();
  const s = h.cat.root.scale.x;
  const top = 1.25 * s;
  const roots = [-1, 0, 1].map((side, i) => {
    const pts = curlPath(new THREE.Vector3(base.x + side * 0.15, 0, base.z - 0.1), top, 0.35, 0.35 * s, i * 2.1);
    const r = new Root(pts, (0.13 + (side === 0 ? 0.04 : 0)) * s);
    fx.add(r.mesh);
    return r;
  });
  let level = 0;
  return {
    charge(f) {
      level = f;
      gsap.to(roots, { grow: f, duration: 0.45, ease: "power2.out", stagger: 0.04 });
      gsap.to(h.cat, { lift: f * top, duration: 0.5, ease: "back.out(1.6)" });
      if (f > 0) h.particles.burst(base.clone().setY(0.15), ELEMENT_COLOR.roots, 10, 1.4, 0.16);
    },
    stopX: () => base.x - 5,
    async block(shard) {
      // The shard flies under the raised wizard and fades away behind.
      await new Promise<void>((r) => gsap.to(shard.position, { x: base.x - 4, duration: 0.35, ease: "none", onComplete: r }));
      fx.drop(shard);
    },
    async dismiss() {
      gsap.to(h.cat, { lift: 0, duration: 0.5, ease: "power2.in" });
      await new Promise<void>((r) => gsap.to(roots, { grow: 0, duration: 0.5, ease: "power2.in", onComplete: r }));
      roots.forEach((r) => fx.drop(r.mesh));
      void level;
    },
  };
}

function flamesDome(fx: Scope): Shield {
  const h = fx.host;
  const dome = fx.add(flameDome());
  const s = h.cat.root.scale.x;
  const at = h.cat.root.position;
  dome.position.set(at.x + 0.1, 0, at.z);
  dome.scale.set(1.7 * s, 2.3 * s, 1.1 * s);
  const off = fx.tick((t) => (dome.material.uniforms.uTime.value = t));
  return {
    charge(f) {
      gsap.to(dome.material.uniforms.uAmt, { value: f, duration: 0.5, ease: "power2.out" });
      if (f > 0) h.particles.burst(new THREE.Vector3(at.x, 0.2, at.z + 0.5), ELEMENT_COLOR.fire, 10, 1.6, 0.16);
    },
    stopX: () => at.x + 1.65 * s,
    async block(shard) {
      // The ice melts into steam on the fire.
      const u = dome.material.uniforms.uHit;
      gsap.fromTo(u, { value: 0.8 }, { value: 0, duration: 0.4 });
      for (let k = 0; k < 14; k++) h.particles.emit(shard.position, new THREE.Vector3(rand(-0.4, 0.4), rand(0.8, 1.6), 0), STEAM, 0.16, 0.9, 0.6);
      fx.drop(shard);
    },
    async dismiss() {
      await new Promise<void>((r) => gsap.to(dome.material.uniforms.uAmt, { value: 0, duration: 0.6, ease: "power2.in", onComplete: r }));
      off();
      fx.drop(dome);
    },
  };
}

export const DEFENSES: Partial<Record<SpellId, (fx: Scope) => Shield>> = {
  stones_wall: stonesWall,
  wind_gust: windGust,
  roots_lift: rootsLift,
  flames_dome: flamesDome,
};
