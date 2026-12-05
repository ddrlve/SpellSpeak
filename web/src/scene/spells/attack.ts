/**
 * Attack spells. Each one has the same choreography at every level; `power`
 * (share of words read clearly, 0 to 1) only scales its size and count.
 * The ghoul's reaction matches the element: burn, shock, crush, bind, sink, fly.
 */
import gsap from "gsap";
import * as THREE from "three";
import type { Actor } from "../actor";
import type { SpellId } from "../../game/spells";
import { bolt, curlPath, ELEMENT_COLOR, glowSprite, ICE, picture, rand, rock, Root, swoosh, sunDisc, vortex, WHITE } from "./kit";
import type { Scope } from "./scope";

type Attack = (fx: Scope, power: number) => Promise<void>;

const FIRE = ELEMENT_COLOR.fire;
const EMBER = new THREE.Color("#ffc25a");
const VIOLET = ELEMENT_COLOR.thunder;
const GOLD = new THREE.Color("#ffd36e");

// ------------------------------------------------------------ shared moves

/** Recoil away from the wizard; heavier hits push further. */
function knock(g: Actor, amount: number): void {
  gsap.killTweensOf(g, "lean,squash,shiftX,flash");
  gsap
    .timeline()
    .set(g, { flash: 0.85 })
    .to(g, { flash: 0, duration: 0.35, ease: "power2.out" })
    .fromTo(g, { lean: -0.25 * amount, squash: 0.18 * amount }, { lean: 0, squash: 0, duration: 0.75, ease: "elastic.out(1, 0.35)" }, 0)
    .fromTo(g, { shiftX: 0.45 * amount }, { shiftX: 0, duration: 0.6, ease: "power3.out" }, 0);
}

/** Element light on the ghoul that fades out, flickering like fire or sparks. */
function aura(fx: Scope, g: Actor, color: THREE.Color, peak: number, seconds: number, flicker: number): Promise<void> {
  g.glowColor.copy(color);
  const start = fx.time;
  return fx.during(seconds, (t) => {
    const k = 1 - (t - start) / seconds;
    g.glow = peak * k * (1 - flicker + flicker * Math.random());
  }).then(() => void (g.glow = 0));
}

/** Embers rise from random points on the ghoul while it burns. */
function burn(fx: Scope, g: Actor, seconds: number, power: number): Promise<void> {
  const p = fx.host.particles;
  const at = new THREE.Vector3();
  void aura(fx, g, FIRE, 0.22 + 0.16 * power, seconds, 0.5);
  return fx.during(seconds, () => {
    if (Math.random() > 0.35 + power * 0.5) return;
    g.pointAt(rand(0.2, 0.8), rand(0.1, 0.9), at);
    p.emit(at, new THREE.Vector3(rand(-0.3, 0.3), rand(0.6, 1.4), 0), Math.random() < 0.6 ? FIRE : EMBER, rand(0.08, 0.16), rand(0.5, 0.9), 1.2);
  });
}

/** A fireball sprite flies along an arc; resolves on impact. */
function fireball(fx: Scope, from: THREE.Vector3, to: THREE.Vector3, size: number, arc: number, seconds: number): Promise<void> {
  const h = fx.host;
  const group = fx.add(new THREE.Group());
  const halo = glowSprite(h.glow, FIRE.clone().multiplyScalar(1.6), size * 1.3, 0.8);
  const ball = picture(h.texture("spell_fireball"), size);
  group.add(halo, ball);
  const ctrl = from.clone().lerp(to, 0.5).add(new THREE.Vector3(0, arc, 0));
  const curve = new THREE.QuadraticBezierCurve3(from, ctrl, to);
  const state = { t: 0 };
  const tangent = new THREE.Vector3();
  return new Promise((resolve) => {
    gsap.to(state, {
      t: 1,
      duration: seconds,
      ease: "power1.in",
      onUpdate: () => {
        curve.getPoint(state.t, group.position);
        curve.getTangent(state.t, tangent);
        // The picture's head points down-right; turn it to the flight direction.
        ball.material.rotation = Math.atan2(tangent.y, tangent.x) + 0.62;
        for (let k = 0; k < 2; k++)
          h.particles.emit(group.position, new THREE.Vector3(rand(-0.3, 0.3), rand(-0.1, 0.5), 0), Math.random() < 0.5 ? FIRE : EMBER, size * 0.22, 0.4, 0.8);
      },
      onComplete: () => {
        fx.drop(group);
        resolve();
      },
    });
  });
}

/** A flickering lightning bolt that is redrawn a few times, then vanishes. */
async function strike(fx: Scope, from: THREE.Vector3, to: THREE.Vector3, width: number, flickers = 3): Promise<void> {
  for (let i = 0; i < flickers; i++) {
    const b = fx.add(bolt(from, to, VIOLET, width, 2));
    await fx.wait(i === 0 ? 0.07 : 0.045);
    fx.drop(b);
    if (i < flickers - 1) await fx.wait(0.02);
  }
}

function shock(fx: Scope, g: Actor, power: number): void {
  g.flash = 1;
  gsap.to(g, { flash: 0, duration: 0.4, ease: "power2.out" });
  gsap.fromTo(g, { jitter: 0.16 + 0.1 * power }, { jitter: 0, duration: 0.7, ease: "power2.in" });
  void aura(fx, g, VIOLET, 0.5, 0.8, 0.7);
}

// ------------------------------------------------------------ the spells

const fireBurn: Attack = async (fx, power) => {
  const h = fx.host;
  const g = h.ghoul();
  const from = h.wandTip();
  const to = g ? g.pointAt(0.5, 0.5) : from.clone().add(new THREE.Vector3(5, 0, 0));
  h.strike();
  await fireball(fx, from, to, 0.75 + 0.45 * power, 1.2, 0.48);
  h.particles.burst(to, FIRE, Math.round(20 + 30 * power), 3.4, 0.26);
  h.flash(FIRE, 0.12);
  h.shake(0.07);
  if (!g) return;
  knock(g, 0.6 + 0.6 * power);
  await burn(fx, g, 1.1 + power, power);
};

const threeFlames: Attack = async (fx, power) => {
  const h = fx.host;
  const g = h.ghoul();
  h.strike();
  const shots = [
    { v: 0.2, arc: 0.2 },
    { v: 0.55, arc: 1.3 },
    { v: 0.88, arc: 2.4 },
  ];
  const hits = shots.map(async (s, i) => {
    await fx.wait(i * 0.13);
    const from = h.wandTip();
    const to = g ? g.pointAt(0.5 + (i - 1) * 0.15, s.v) : from.clone().add(new THREE.Vector3(5, s.v * 2 - 1, 0));
    await fireball(fx, from, to, 0.5 + 0.3 * power, s.arc, 0.5);
    h.particles.burst(to, FIRE, Math.round(10 + 14 * power), 2.6, 0.2);
    h.shake(0.05);
    if (g) knock(g, 0.45 + 0.3 * power);
  });
  await Promise.all(hits);
  if (g) await burn(fx, g, 0.9 + power, power);
};

const goldenSun: Attack = async (fx, power) => {
  const h = fx.host;
  const g = h.ghoul();
  const from = h.wandTip();
  const above = g ? g.pointAt(0.5, 1).add(new THREE.Vector3(0, 1.6, -1.5)) : from.clone().add(new THREE.Vector3(3, 3, -1.5));
  // The charge rises like a seed of light, then opens into the sun.
  const seed = fx.add(glowSprite(h.glow, GOLD.clone().multiplyScalar(2), 0.5));
  seed.position.copy(from);
  await new Promise<void>((r) => gsap.to(seed.position, { x: above.x, y: above.y, z: above.z, duration: 0.55, ease: "power2.inOut", onComplete: r }));
  fx.drop(seed);
  const sun = fx.add(sunDisc());
  sun.position.copy(above);
  sun.scale.setScalar(2.6 + 1.6 * power);
  const offSun = fx.tick((t) => (sun.material.uniforms.uTime.value = t));
  gsap.to(sun.material.uniforms.uAmt, { value: 1, duration: 0.5, ease: "power2.out" });
  h.flash(GOLD, 0.22, 1.2);
  if (g) {
    // Melting: warm light, the ghoul sags, and meltwater drips off it.
    g.glowColor.copy(GOLD);
    gsap.to(g, { glow: 0.25 + 0.15 * power, duration: 0.5 });
    gsap.to(g, { squash: 0.1 + 0.1 * power, duration: 1.2, ease: "sine.inOut" });
    const at = new THREE.Vector3();
    await fx.during(1.5, () => {
      if (Math.random() < 0.6) h.particles.emit(sun.position, new THREE.Vector3(rand(-1.2, 1.2), rand(-2.6, -1.6), 0), GOLD, 0.1, 0.8);
      if (Math.random() < 0.3 + power * 0.5) {
        g.pointAt(rand(0.2, 0.8), rand(0.2, 0.7), at);
        h.particles.emit(at, new THREE.Vector3(rand(-0.1, 0.1), -0.2, 0), ICE, 0.09, 0.9, -5);
      }
    });
    gsap.to(g, { glow: 0, duration: 0.6 });
    gsap.to(g, { squash: 0, duration: 0.8, ease: "elastic.out(1, 0.4)" });
  } else await fx.wait(1.2);
  await new Promise<void>((r) => gsap.to(sun.material.uniforms.uAmt, { value: 0, duration: 0.6, onComplete: r }));
  offSun();
  fx.drop(sun);
};

/** The charge flies up out of sight, then the bolt comes down. */
async function sendUp(fx: Scope, color: THREE.Color): Promise<void> {
  const h = fx.host;
  const up = fx.add(glowSprite(h.glow, color.clone().multiplyScalar(2), 0.45));
  up.position.copy(h.wandTip());
  await new Promise<void>((r) => gsap.to(up.position, { y: h.view().top + 1, duration: 0.3, ease: "power2.in", onComplete: r }));
  fx.drop(up);
}

const thunderStrike: Attack = async (fx, power) => {
  const h = fx.host;
  const g = h.ghoul();
  h.strike();
  await sendUp(fx, VIOLET);
  h.dim(0.35, 0.18);
  await fx.wait(0.2);
  const to = g ? g.pointAt(0.5, 0.75) : h.wandTip().add(new THREE.Vector3(4, 0, 0));
  const from = new THREE.Vector3(to.x + rand(-1, 1), h.view().top, to.z);
  const hit = strike(fx, from, to, 0.13 + 0.09 * power, 3);
  h.flash(WHITE, 0.45 + 0.25 * power, 0.3);
  h.shake(0.16 + 0.08 * power);
  h.particles.burst(to, VIOLET, Math.round(24 + 30 * power), 4, 0.24);
  h.particles.burst(to, WHITE, 12, 3, 0.14);
  if (g) shock(fx, g, power);
  await hit;
  h.dim(0, 0.5);
  await fx.wait(0.6);
};

const crownBreak: Attack = async (fx, power) => {
  const h = fx.host;
  const g = h.ghoul();
  h.strike();
  if (!g) return fx.wait(0.5);
  const crackles = 5 + Math.round(6 * power);
  for (let i = 0; i < crackles; i++) {
    const k = i / crackles;
    const head = g.pointAt(0.5, 0.98);
    const rx = g.width * (0.75 - 0.25 * k);
    const ry = 0.2;
    const n = 7;
    const ring: THREE.Vector3[] = [];
    for (let j = 0; j <= n; j++) {
      const a = (j / n) * Math.PI * 2;
      ring.push(new THREE.Vector3(head.x + Math.cos(a) * rx, head.y + Math.sin(a) * ry, head.z + 0.2));
    }
    const parts: THREE.Object3D[] = [];
    for (let j = 0; j < n; j++) parts.push(fx.add(bolt(ring[j], ring[j + 1], i === crackles - 1 ? GOLD : VIOLET, 0.07, 0)));
    // Crown spikes on the front half.
    for (let j = 0; j < n; j++) {
      const p = ring[j];
      if (p.y > head.y + 0.02) continue;
      parts.push(fx.add(bolt(p, p.clone().add(new THREE.Vector3(0, 0.45 + 0.3 * power, 0)), VIOLET, 0.06, 0)));
    }
    g.jitter = 0.05;
    await fx.wait(0.07);
    parts.forEach((p) => fx.drop(p));
  }
  // The crown breaks.
  const head = g.pointAt(0.5, 0.98);
  h.flash(WHITE, 0.35, 0.35);
  h.shake(0.14);
  h.particles.burst(head, GOLD, Math.round(20 + 24 * power), 4.2, 0.2);
  h.particles.burst(head, VIOLET, 20, 3, 0.18);
  shock(fx, g, power);
  gsap.fromTo(g, { squash: 0.26 }, { squash: 0, duration: 0.9, ease: "elastic.out(1, 0.3)" });
  await fx.wait(0.7);
};

const worldOfThunder: Attack = async (fx, power) => {
  const h = fx.host;
  const g = h.ghoul();
  h.strike();
  await sendUp(fx, VIOLET);
  h.dim(0.55, 0.3);
  await fx.wait(0.3);
  const { width, top } = h.view();
  const count = 4 + Math.round(6 * power);
  const strikes: Promise<void>[] = [];
  for (let i = 0; i < count; i++) {
    const onGhoul = g && (i === count - 1 || i === Math.floor(count / 2));
    const to = onGhoul ? g.pointAt(0.5, 0.7) : new THREE.Vector3(rand(-width * 0.5, width * 0.5), 0, rand(-6, 0.5));
    const from = new THREE.Vector3(to.x + rand(-1.5, 1.5), top + 2, to.z);
    strikes.push(strike(fx, from, to, onGhoul ? 0.18 : 0.12, 2));
    h.flash(i % 2 ? WHITE : VIOLET, onGhoul ? 0.5 : 0.22, 0.25);
    h.shake(onGhoul ? 0.18 : 0.07);
    h.particles.burst(to, VIOLET, onGhoul ? 30 : 12, 3.2, 0.2);
    if (onGhoul && g) shock(fx, g, power);
    await fx.wait(rand(0.09, 0.17));
  }
  await Promise.all(strikes);
  h.dim(0, 0.7);
  await fx.wait(0.5);
};

const stonesCrush: Attack = async (fx, power) => {
  const h = fx.host;
  const g = h.ghoul();
  h.strike();
  await sendUp(fx, ELEMENT_COLOR.earth);
  const count = 1 + Math.round(2 * power);
  const base = g ? g.root.position.clone() : h.wandTip().add(new THREE.Vector3(4, -1, 0));
  const tall = g ? g.height * g.root.scale.y : 2;
  for (let i = 0; i < count; i++) {
    const r = rand(0.42, 0.6) * (0.8 + 0.4 * power);
    const stone = fx.add(rock(r));
    const land = new THREE.Vector3(base.x + rand(-0.25, 0.25), tall * 0.75, base.z + 0.3);
    stone.position.set(land.x + rand(-0.4, 0.4), h.view().top + 1.5, land.z);
    stone.rotation.set(rand(0, 6), rand(0, 6), rand(0, 6));
    gsap.to(stone.rotation, { x: `+=${rand(3, 6)}`, z: `+=${rand(2, 4)}`, duration: 0.5, ease: "none" });
    await new Promise<void>((done) => gsap.to(stone.position, { x: land.x, y: land.y, duration: 0.45, ease: "power3.in", onComplete: done }));
    h.shake(0.12 + 0.05 * power);
    h.particles.burst(new THREE.Vector3(base.x, 0.2, base.z + 0.3), ELEMENT_COLOR.earth, 24, 3, 0.26);
    if (g) {
      gsap.killTweensOf(g, "squash,lean,flash");
      g.flash = 0.6;
      gsap.to(g, { flash: 0, duration: 0.3 });
      gsap.fromTo(g, { squash: 0.32 }, { squash: 0, duration: 0.8, ease: "elastic.out(1, 0.3)" });
    }
    // The stone bounces off to the side and settles, then sinks away.
    const side = i % 2 ? -1 : 1;
    gsap
      .timeline()
      .to(stone.position, { x: land.x + side * rand(0.9, 1.5), duration: 0.7, ease: "power1.out" })
      .to(stone.position, { y: land.y + 0.6, duration: 0.25, ease: "power2.out" }, 0)
      .to(stone.position, { y: r * 0.7, duration: 0.45, ease: "bounce.out" }, 0.25)
      .to(stone.position, { y: -r * 1.5, duration: 0.6, ease: "power1.in" }, 1.6)
      .call(() => fx.drop(stone));
    await fx.wait(0.22);
  }
  await fx.wait(0.6);
};

const rootsBind: Attack = async (fx, power) => {
  const h = fx.host;
  const g = h.ghoul();
  h.strike();
  const at = g ? g.root.position.clone() : h.wandTip().add(new THREE.Vector3(4, -1, 0));
  const w = g ? g.width * 0.55 : 0.6;
  const tall = (g ? g.height * g.root.scale.y : 2) * (0.35 + 0.3 * power);
  // A trail of dirt runs along the ground from the wizard to the ghoul first.
  const from = h.cat.root.position.clone();
  const trailStart = fx.time;
  await fx.during(0.35, (t) => {
    const k = Math.min(1, (t - trailStart) / 0.35);
    const p = from.clone().lerp(at, Math.random() * k);
    h.particles.emit(p.setY(0.1), new THREE.Vector3(0, rand(0.5, 1.2), 0), ELEMENT_COLOR.earth, 0.12, 0.5, -3);
  });
  const roots: Root[] = [];
  const n = 4 + Math.round(2 * power);
  for (let i = 0; i < n; i++) {
    const r = new Root(curlPath(at, tall * rand(0.8, 1.1), rand(0.5, 0.85), w, (i / n) * Math.PI * 2), rand(0.07, 0.11));
    roots.push(r);
    fx.add(r.mesh);
    gsap.to(r, { grow: 1, duration: 0.55, delay: i * 0.06, ease: "power2.out" });
  }
  h.particles.burst(at.clone().setY(0.2), ELEMENT_COLOR.roots, 26, 2.4, 0.2);
  h.shake(0.06);
  if (g) {
    gsap.killTweensOf(g, "lift,lean");
    g.lift = 0;
    void aura(fx, g, ELEMENT_COLOR.roots, 0.25, 1.4, 0.2);
    const start = fx.time;
    await fx.during(1.4, (t) => {
      const k = 1 - (t - start) / 1.4;
      g.lean = Math.sin((t - start) * 16) * 0.09 * k;
      g.squash = 0.06 * k;
    });
    g.lean = 0;
    g.squash = 0;
  } else await fx.wait(1.2);
  await new Promise<void>((done) => gsap.to(roots, { grow: 0, duration: 0.4, ease: "power2.in", stagger: 0.04, onComplete: done }));
  roots.forEach((r) => fx.drop(r.mesh));
};

const whirlpool: Attack = async (fx, power) => {
  const h = fx.host;
  const g = h.ghoul();
  h.strike();
  const at = g ? g.root.position.clone() : h.wandTip().add(new THREE.Vector3(4, -1, 0));
  const pool = fx.add(vortex());
  pool.position.set(at.x, 0.04, at.z + 0.2);
  const size = (g ? g.width * 2.4 : 2.6) * (0.7 + 0.4 * power);
  pool.scale.set(size, size * 0.7, 1);
  const offPool = fx.tick((t) => (pool.material.uniforms.uTime.value = t));
  gsap.to(pool.material.uniforms.uAmt, { value: 1, duration: 0.5, ease: "power2.out" });
  const spray = fx.tick((t) => {
    for (let k = 0; k < 2; k++) {
      const a = t * 6 + k * Math.PI + rand(-0.3, 0.3);
      const r = size * 0.45;
      const p = new THREE.Vector3(at.x + Math.cos(a) * r, 0.1, at.z + 0.2 + Math.sin(a) * r * 0.5);
      h.particles.emit(p, new THREE.Vector3(-Math.sin(a) * 2, rand(0.6, 1.4), Math.cos(a)), ELEMENT_COLOR.water, 0.12, 0.6, -3);
    }
  });
  if (g) {
    const turns = Math.max(1, Math.round(2 * power));
    gsap.killTweensOf(g, "spin,sink,lift");
    await Promise.all([
      new Promise<void>((r) => gsap.to(g, { spin: Math.PI * 2 * turns, duration: 1.4, ease: "power2.in", onComplete: r })),
      new Promise<void>((r) => gsap.to(g, { sink: 0.25 + 0.4 * power, duration: 1.4, ease: "power2.in", onComplete: r })),
    ]);
    g.spin = 0;
    h.particles.burst(new THREE.Vector3(at.x, 0.3, at.z + 0.3), ELEMENT_COLOR.water, 36, 3.6, 0.22);
    gsap.to(g, { sink: 0, duration: 0.7, delay: 0.2, ease: "back.out(2)" });
  } else await fx.wait(1.2);
  spray();
  await new Promise<void>((r) => gsap.to(pool.material.uniforms.uAmt, { value: 0, duration: 0.5, onComplete: r }));
  offPool();
  fx.drop(pool);
};

const throwBack: Attack = async (fx, power) => {
  const h = fx.host;
  const g = h.ghoul();
  h.strike();
  const from = h.wandTip();
  const to = g ? g.pointAt(0.5, 0.5) : from.clone().add(new THREE.Vector3(5, 0, 0));
  const n = 4 + Math.round(3 * power);
  for (let i = 0; i < n; i++) {
    const y = rand(-0.7, 1.1);
    const pts = [
      from.clone().add(new THREE.Vector3(0, y * 0.4, 0.2)),
      from.clone().lerp(to, 0.45).add(new THREE.Vector3(0, y + rand(-0.2, 0.3), 0.2)),
      to.clone().add(new THREE.Vector3(1.6, y * 0.8, 0.2)),
    ];
    const s = fx.add(swoosh(pts, rand(0.12, 0.22), ELEMENT_COLOR.wind));
    gsap.to(s.material.uniforms.uHead, { value: 1.6, duration: 0.5, delay: i * 0.05, ease: "power1.in", onComplete: () => fx.drop(s) });
  }
  // Leaves carried by the wind.
  void fx.during(0.6, () => {
    const p = from.clone().lerp(to, Math.random());
    p.y += rand(-0.8, 0.8);
    h.particles.emit(p, new THREE.Vector3(rand(4, 7), rand(-0.3, 0.6), 0), Math.random() < 0.5 ? ELEMENT_COLOR.roots : ELEMENT_COLOR.wind, 0.1, 0.5);
  });
  await fx.wait(0.3);
  h.shake(0.1);
  if (!g) return fx.wait(0.6);
  const home = g.root.position.clone();
  const far = 1 + 2.2 * power;
  gsap.killTweensOf(g, "lean,lift,flash");
  g.flash = 0.6;
  gsap.to(g, { flash: 0, duration: 0.3 });
  await gsap
    .timeline()
    .to(g.root.position, { x: home.x + far, z: home.z - far * 1.4, duration: 0.55, ease: "power3.out" })
    .to(g, { lift: 0.6 + 0.6 * power, duration: 0.28, ease: "power2.out" }, 0)
    .to(g, { lift: 0, duration: 0.3, ease: "bounce.out" }, 0.28)
    .to(g, { lean: -0.7, duration: 0.3, ease: "power2.out" }, 0)
    .to(g, { lean: 0, duration: 0.6, ease: "elastic.out(1, 0.4)" }, 0.55);
  // It hops back to its spot.
  await gsap
    .timeline()
    .to(g.root.position, { x: home.x, z: home.z, duration: 0.7, ease: "power1.inOut" })
    .to(g, { lift: 0.35, duration: 0.17, yoyo: true, repeat: 3, ease: "sine.inOut" }, 0);
};

export const ATTACKS: Partial<Record<SpellId, Attack>> = {
  fire_burn: fireBurn,
  three_flames: threeFlames,
  golden_sun: goldenSun,
  thunder_strike: thunderStrike,
  crown_break: crownBreak,
  world_of_thunder: worldOfThunder,
  stones_crush: stonesCrush,
  roots_bind: rootsBind,
  whirlpool,
  throw_back: throwBack,
};

