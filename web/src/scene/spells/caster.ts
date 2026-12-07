/**
 * Runs one spell from start to end:
 *   begin()   reading starts: attack spells light a charge orb on the wand,
 *             defense spells make the ghoul gather ice shards.
 *   charge(f) a word was read clearly; f is the share of words lit so far.
 *             The orb grows, or the shield is built a bit more.
 *   release(p) reading ended with power p (share of words read clearly):
 *             the spell plays at that strength.
 */
import gsap from "gsap";
import * as THREE from "three";
import type { Spell } from "../../game/spells";
import { ATTACKS } from "./attack";
import { DEFENSES, type Shield } from "./defense";
import { ELEMENT_COLOR, glowSprite, ICE, iceShard, rand, WHITE } from "./kit";
import { Scope, type FxHost } from "./scope";

/** Below this power the spell fizzles: a puff, no effect on the ghoul. Design rule. */
const FIZZLE = 0.25;
const SHARDS = 5;

export class Caster {
  private readonly fx: Scope;
  private spell: Spell | null = null;
  private level = 0;
  private orb: THREE.Group | null = null;
  private shield: Shield | null = null;
  private shards: THREE.Mesh[] = [];
  private offOrbit: (() => void) | null = null;

  private readonly host: FxHost;

  constructor(host: FxHost) {
    this.host = host;
    this.fx = new Scope(host);
  }

  get color(): THREE.Color {
    return this.spell ? ELEMENT_COLOR[this.spell.element] : ELEMENT_COLOR.sun;
  }

  prepare(spell: Spell): void {
    this.clear();
    this.spell = spell;
  }

  begin(): void {
    const spell = this.spell;
    if (!spell) return;
    this.reset();
    if (spell.kind === "attack") this.lightOrb();
    else {
      this.shield = DEFENSES[spell.id]?.(this.fx) ?? null;
      this.gatherShards();
    }
  }

  charge(f: number): void {
    const prev = this.level;
    this.level = f;
    if (this.shield) this.shield.charge(f);
    if (this.orb) {
      const s = 0.35 + 0.85 * f;
      gsap.to(this.orb.scale, { x: s, y: s, z: s, duration: 0.35, ease: "back.out(3)" });
      this.host.particles.burst(this.orb.position, this.color, 8 + Math.round(10 * f), 1.4, 0.12);
    }
    // The wizard leans into the spell; the ghoul gets nervous.
    const cat = this.host.cat;
    if (this.spell?.kind === "attack") gsap.to(cat, { lean: 0.07 * f, squash: 0.04 * f, duration: 0.3, ease: "power2.out" });
    const g = this.host.ghoul();
    if (g && this.spell?.kind === "attack" && f > prev) gsap.to(g, { jitter: 0.012 + 0.03 * f, duration: 0.2 });
  }

  /** Plays the spell. Resolves when its effect is over. */
  async release(power: number): Promise<void> {
    const spell = this.spell;
    if (!spell) return;
    const g = this.host.ghoul();
    if (g) gsap.to(g, { jitter: 0, duration: 0.2 });
    gsap.to(this.host.cat, { lean: 0, squash: 0, duration: 0.25 });
    if (spell.kind === "attack") {
      const orb = this.orb;
      this.orb = null;
      if (orb) this.fx.drop(orb);
      if (power < FIZZLE) return this.fizzle();
      await ATTACKS[spell.id]?.(this.fx, power);
    } else await this.defend(power);
  }

  private lightOrb(): void {
    const h = this.host;
    const orb = this.fx.add(new THREE.Group());
    orb.add(glowSprite(h.glow, this.color.clone().multiplyScalar(1.8), 0.9, 0.9), glowSprite(h.glow, WHITE, 0.38));
    orb.scale.setScalar(0.001);
    gsap.to(orb.scale, { x: 0.35, y: 0.35, z: 0.35, duration: 0.4, ease: "back.out(2)" });
    this.orb = orb;
    const tip = new THREE.Vector3();
    this.fx.tick((t) => {
      if (!this.orb) return;
      tip.copy(h.wandTip());
      orb.position.set(tip.x + 0.1, tip.y + 0.18 + Math.sin(t * 5) * 0.03, tip.z + 0.1);
      // Motes are drawn into the orb, faster as it grows.
      if (Math.random() < 0.25 + this.level * 0.6) {
        const a = rand(0, Math.PI * 2);
        const r = 0.5 + this.level * 0.4;
        const from = orb.position.clone().add(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0));
        h.particles.emit(from, orb.position.clone().sub(from).multiplyScalar(2.6), this.color, 0.07, 0.35);
      }
    });
  }

  private fizzle(): Promise<void> {
    const h = this.host;
    const at = h.wandTip();
    h.particles.burst(at, new THREE.Color("#9a9aa6"), 14, 1, 0.18);
    gsap.fromTo(h.cat, { squash: -0.05 }, { squash: 0, duration: 0.6, ease: "elastic.out(1, 0.4)" });
    return this.fx.wait(0.5);
  }

  /** The ghoul pulls ice out of the air while the player reads. */
  private gatherShards(): void {
    const h = this.host;
    const g = h.ghoul();
    if (!g) return;
    g.glowColor.copy(ICE);
    gsap.to(g, { glow: 0.3, duration: 1.2 });
    for (let i = 0; i < SHARDS; i++) {
      const s = this.fx.add(iceShard(0.17));
      s.scale.setScalar(0.001);
      gsap.to(s.scale, { x: 1, y: 1, z: 1, duration: 0.5, delay: 0.3 + i * 0.35, ease: "back.out(2)" });
      this.shards.push(s);
    }
    const c = new THREE.Vector3();
    this.offOrbit = this.fx.tick((t) => {
      const ghoul = h.ghoul();
      if (!ghoul) return;
      ghoul.pointAt(0.5, 0.55, c);
      this.shards.forEach((s, i) => {
        const a = t * 1.6 + (i / SHARDS) * Math.PI * 2;
        s.position.set(c.x + Math.cos(a) * ghoul.width * 0.75, c.y + Math.sin(a) * 0.45 + 0.2, c.z + Math.sin(a) * 0.4 + 0.3);
        // Points at the wizard, ready to fly.
        s.rotation.set(0, 0, Math.PI + Math.sin(t * 3 + i) * 0.15);
      });
    });
  }

  private async defend(power: number): Promise<void> {
    const h = this.host;
    const g = h.ghoul();
    this.offOrbit?.();
    this.offOrbit = null;
    const shield = this.shield;
    this.shield = null;
    const shards = this.shards;
    this.shards = [];
    if (!g || shards.length === 0) {
      await shield?.dismiss();
      return;
    }
    // The ghoul winds up, then throws its shards one after another.
    gsap.timeline().to(g, { lean: 0.18, squash: 0.1, duration: 0.25, ease: "power2.out" }).to(g, { lean: -0.12, squash: -0.06, duration: 0.12 }).to(g, { lean: 0, squash: 0, duration: 0.5, ease: "elastic.out(1, 0.4)" });
    gsap.to(g, { glow: 0, duration: 0.8 });
    await this.fx.wait(0.3);
    const blocked = power < FIZZLE || !shield ? 0 : Math.round(power * SHARDS);
    const order = shards.map((_, i) => i).sort(() => Math.random() - 0.5);
    const stopped = new Set(order.slice(0, blocked));
    const flights = shards.map(async (s, i) => {
      await this.fx.wait(i * 0.13);
      // Aimed where the wizard stands, so a lifted wizard (Roots Lift) lets it pass under.
      const target = h.cat.pointAt(0.5, 0.45);
      target.y -= h.cat.lift * h.cat.root.scale.y;
      const stop = stopped.has(i) && shield ? Math.max(shield.stopX(), target.x) : target.x;
      const from = s.position.clone();
      const to = from.clone().lerp(target, (from.x - stop) / Math.max(0.01, from.x - target.x));
      s.rotation.z = Math.atan2(to.y - from.y, to.x - from.x);
      await new Promise<void>((r) => gsap.to(s.position, { x: to.x, y: to.y, z: to.z, duration: 0.32, ease: "power1.in", onComplete: r }));
      if (stopped.has(i) && shield) await shield.block(s);
      else this.hitWizard(s);
    });
    await Promise.all(flights);
    await this.fx.wait(0.3);
    await shield?.dismiss();
  }

  private hitWizard(shard: THREE.Mesh): void {
    const h = this.host;
    const cat = h.cat;
    h.particles.burst(shard.position, ICE, 16, 2.4, 0.16);
    this.fx.drop(shard);
    h.shake(0.06);
    cat.glowColor.copy(ICE);
    gsap.fromTo(cat, { glow: 0.6 }, { glow: 0, duration: 0.8 });
    gsap.fromTo(cat, { lean: 0.22, squash: 0.12 }, { lean: 0, squash: 0, duration: 0.8, ease: "elastic.out(1, 0.35)" });
  }

  /** Back to the state before begin(), keeping the chosen spell. */
  private reset(): void {
    this.fx.clear();
    this.orb = null;
    this.shield = null;
    this.shards = [];
    this.offOrbit = null;
    this.level = 0;
    const g = this.host.ghoul();
    if (g) {
      g.glow = 0;
      g.jitter = 0;
    }
  }

  update(t: number, dt: number): void {
    this.fx.update(t, dt);
  }

  /** Stops and removes everything (leaving the reading). */
  clear(): void {
    this.reset();
    this.host.cat.glow = 0;
    this.host.cat.lift = 0;
  }
}
