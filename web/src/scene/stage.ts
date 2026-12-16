/**
 * The 2.5D forest stage. A painted background per level (see backdrop.ts) sits
 * behind everything, with light shafts and fireflies in between and the
 * characters on the ground plane; dark levels add an aura behind each character.
 * The game calls the small action API at the bottom; it never reads state back.
 */
import gsap from "gsap";
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { Actor } from "./actor";
import { Backdrop } from "./backdrop";
import { CAT_ATTACK, CAT_READY, FRIEND_FACES, type Pose } from "./poses";
import { fireflies, magicRing, Particles } from "./fx";
import { lightShaft, radialGlow } from "./textures";
import type { Spell } from "../game/spells";
import { Caster } from "./spells/caster";
import { loadArt } from "./spells/pictures";
import type { FxHost } from "./spells/scope";

export type StageMode = "title" | "map" | "battle";

interface Mood {
  fog: string;
  actor: string;
  shaft: string;
  fly: string;
  /** Rim light around the wizard and around the ghoul: colour and strength (0 to 1). Only dark levels need it. */
  catAura: [string, number];
  foeAura: [string, number];
}

const NO_AURA: [string, number] = ["#ffffff", 0];

const MOODS: Record<string, Mood> = {
  dusk: { fog: "#a8cbbf", actor: "#f1f1ff", shaft: "#ffe3a3", fly: "#f4ffb0", catAura: NO_AURA, foeAura: NO_AURA },
  c1: { fog: "#c2e4d4", actor: "#ffffff", shaft: "#fff1c2", fly: "#e9ff9a", catAura: NO_AURA, foeAura: NO_AURA },
  c2: { fog: "#d9d2c6", actor: "#fff6ee", shaft: "#ffd7a8", fly: "#ffe9c2", catAura: NO_AURA, foeAura: NO_AURA },
  // Dark levels: a warm gold rim around the wizard, a purple one around the ghoul.
  c3: { fog: "#4d4a86", actor: "#d9d4ff", shaft: "#c9b8ff", fly: "#ffe9a8", catAura: ["#ffd36e", 0.6], foeAura: ["#c98bff", 0.7] },
  c4: { fog: "#a88a7a", actor: "#fff0e0", shaft: "#ffc27e", fly: "#ffd9a0", catAura: ["#ffd36e", 0.6], foeAura: ["#c07bff", 0.75] },
};

const GOLD = new THREE.Color("#ffd36e");
const AMBER = new THREE.Color("#ff9d3c");
const MINT = new THREE.Color("#b8ffe1");

const ASSET = (name: string) => `${import.meta.env.BASE_URL}assets/${name}`;

/** Where the freed friends stand, from the wizard (world units, before scaling). */
const COMPANION_X = { bunny: 1.35, fox: -1.85 } as const;
const COMPANION_Z = { bunny: -0.8, fox: -0.8 } as const;
/**
 * Sprite height of a friend standing by the wizard (the wizard is 2.5). Both friend
 * sprites are cropped tight and their heads are about as wide at the same height,
 * so they share one height; they also share one depth so neither looks smaller.
 */
const COMPANION_HEIGHT = 1.95;

export class Stage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly timer = new THREE.Timer();
  private readonly loader = new THREE.TextureLoader();
  private readonly glow = radialGlow();
  private readonly particles = new Particles(700, this.glow);
  private readonly ring = magicRing();
  private readonly tex = new Map<string, THREE.Texture>();
  private readonly reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  private backdrop!: Backdrop;
  /** Tweened by setMood; copied onto the actors every frame so a ghoul that arrives later gets it too. */
  private readonly auraCat = { color: new THREE.Color("#ffffff"), strength: 0 };
  private readonly auraFoe = { color: new THREE.Color("#ffffff"), strength: 0 };
  private readonly fog = new THREE.Fog("#c2e4d4", 24, 95);
  private flies!: THREE.Points;
  private shafts: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];
  private cat!: Actor;
  private ghoul: Actor | null = null;
  private friend: Actor | null = null;
  /** Freed friends who stand by the wizard on the title and map screens. */
  private companions = new Map<"bunny" | "fox", Actor>();
  /** Where the wizard is heading in the current mode, for the companions. */
  private catTargetX = 0;

  private mode: StageMode = "title";
  private readonly rig = { x: 0, y: 1.6, z: 11, lookY: 1.2, shakeX: 0, shakeY: 0 };
  private readonly pointer = new THREE.Vector2();
  private readonly parallax = new THREE.Vector2();
  private level = 0;
  private castTimer: gsap.core.Tween | null = null;
  private frameTimes: number[] = [];
  private lowQuality = false;
  private readonly ray = new THREE.Raycaster();
  private listening = false;
  private nextFidget = 4;
  private lastCastAt = 0;
  /** Called when the player clicks a character (for a sound). */
  onPoke: ((who: "cat" | "ghoul") => void) | null = null;
  private visW = 10;
  private visH = 6;
  private catHome = new THREE.Vector3();
  /** Free vertical band (CSS px) the characters must stand in, on small screens. */
  private area: { top: number; bottom: number } | null = null;
  /** Screen x (px) the wizard and friends must stay left of, so they do not stand under the title text; null: no limit. */
  private companionLimit: number | null = null;
  private actorScale = 1;
  private ghoulHome = new THREE.Vector3();
  private caster!: Caster;
  private readonly flashPlane = overlay(THREE.AdditiveBlending, 31);
  private readonly dimPlane = overlay(THREE.NormalBlending, 30);

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    // Phones share the CPU and GPU with the speech model, so render lighter there.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, window.matchMedia("(pointer: coarse)").matches ? 1.5 : 2));
    this.renderer.setClearColor("#0b231b");
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.5, 1.0);
    this.composer.addPass(this.bloom);
    this.bloom.enabled = !window.matchMedia("(pointer: coarse)").matches;
    this.composer.addPass(new OutputPass());
    this.timer.connect(document);
    if (import.meta.env.DEV) (window as unknown as { __stage: Stage }).__stage = this;
    window.addEventListener("resize", () => this.layout());
    window.addEventListener("pointermove", (e) => {
      this.pointer.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
      if (e.target === canvas) canvas.style.cursor = this.pick() ? "pointer" : "";
    });
    canvas.addEventListener("pointerdown", () => this.poke(this.pick()));
  }

  async load(): Promise<void> {
    const names = [CAT_READY.texture, CAT_ATTACK.texture, "friend_bunny", "friend_fox", "spell_fireball", ...Array.from({ length: 10 }, (_, i) => `ghoul_${i}`)];
    await Promise.all([
      ...names.map(async (n) => {
        const t = await this.loader.loadAsync(ASSET(`${n}.png`));
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 4;
        this.tex.set(n, t);
      }),
      loadArt(),
    ]);
    this.backdrop = new Backdrop(this.loader, ASSET, this.renderer.capabilities.getMaxAnisotropy());
    // The first picture is ready before the first frame; the other levels load while the title is up.
    await this.backdrop.setMood("dusk", 0);
    this.build();
    this.layout();
    this.setMood("dusk", 0);
    this.renderer.setAnimationLoop(() => this.frame());
    this.backdrop.preload();
  }

  private build(): void {
    const s = this.scene;
    // The painted background rides on the camera, so it always fills the view.
    s.add(this.camera);
    this.camera.add(this.backdrop.group);
    s.fog = this.fog;

    const shaftTex = lightShaft();
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ map: shaftTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.05 }),
      );
      m.position.set(-4 + i * 4.2, 4.6, -10 + i * 0.4);
      m.scale.set(0.7 + (i % 2) * 0.5, 9, 1);
      m.rotation.z = -0.32;
      m.renderOrder = -5;
      this.shafts.push(m);
      s.add(m);
    }

    this.flies = fireflies(this.reduced ? 25 : 70, this.glow, new THREE.Vector3(18, 6, 8));
    this.flies.position.set(0, -0.2, -2);
    s.add(this.flies);

    this.ring.scale.set(2.6, 2.6, 1);
    s.add(this.ring);

    this.cat = new Actor(this.tex.get(CAT_READY.texture)!, this.glow, { height: 2.5, sway: 0.035, breath: 0.024 });
    this.setCatPose(CAT_READY);
    s.add(this.cat.root);
    s.add(this.particles.points);

    // Only the 3D spell props (roots, ice) use lit materials.
    const sun = new THREE.DirectionalLight("#fff1d6", 2.2);
    sun.position.set(-3, 6, 5);
    s.add(new THREE.HemisphereLight("#dff3ff", "#3b2f22", 1.4), sun);
    this.dimPlane.material.color.set("#0a0718");
    s.add(this.flashPlane, this.dimPlane);
    this.caster = new Caster(this.fxHost());
  }

  /** What the spell effects may use; see spells/scope.ts. */
  private fxHost(): FxHost {
    const stage = this;
    return {
      scene: this.scene,
      particles: this.particles,
      glow: this.glow,
      reduced: this.reduced,
      cat: this.cat,
      ghoul: () => this.ghoul,
      texture: (name) => this.tex.get(name)!,
      wandTip: () => this.wandTip(),
      view: () => ({ width: this.visW, top: this.rig.lookY + this.visH / 2 + 0.5 }),
      shake: (a) => this.shake(a),
      flash(color, amount, seconds = 0.35) {
        if (stage.reduced) amount *= 0.4;
        stage.flashPlane.material.color.copy(color);
        gsap.fromTo(stage.flashPlane.material, { opacity: amount }, { opacity: 0, duration: seconds, ease: "power2.out" });
      },
      dim(amount, seconds) {
        gsap.to(stage.dimPlane.material, { opacity: amount, duration: seconds, ease: "power2.inOut" });
      },
      strike: () => this.strike(),
    };
  }

  /** Fit the layers and the character spots to the current window. */
  private layout(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w / 2, h / 2);
    this.camera.aspect = w / h;
    const portrait = w / h < 0.9;
    this.rig.z = portrait ? 15 : 10.5;
    this.camera.updateProjectionMatrix();
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.visH = 2 * this.rig.z * tan;
    this.visW = this.visH * this.camera.aspect;


    const sep = portrait ? 0.26 : 0.27;
    this.catHome.set(-this.visW * sep, 0, 0);
    this.ghoulHome.set(this.visW * (portrait ? 0.24 : 0.25), 0, 0);
    const pointScale = h / (2 * tan);
    this.particles.scale = pointScale;
    (this.flies.material as THREE.ShaderMaterial).uniforms.uScale.value = pointScale;
    this.applyMode(this.mode, 0);
  }

  private frame(): void {
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.05);
    const t = this.timer.getElapsed();

    if (!this.reduced) {
      this.parallax.x = THREE.MathUtils.damp(this.parallax.x, this.pointer.x, 2.5, dt);
      this.parallax.y = THREE.MathUtils.damp(this.parallax.y, this.pointer.y, 2.5, dt);
    }
    const drift = this.reduced ? 0 : 1;
    this.camera.position.set(
      this.rig.x + this.parallax.x * 0.45 + Math.sin(t * 0.21) * 0.18 * drift + this.rig.shakeX,
      this.rig.y - this.parallax.y * 0.2 + Math.sin(t * 0.33) * 0.06 * drift + this.rig.shakeY,
      this.rig.z,
    );
    this.camera.lookAt(this.rig.x * 0.6, this.rig.lookY, 0);

    (this.flies.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
    this.ring.material.uniforms.uTime.value = t;
    this.ring.material.uniforms.uLevel.value = THREE.MathUtils.damp(this.ring.material.uniforms.uLevel.value, this.level, 12, dt);
    this.ring.position.set(this.cat.root.position.x, 0.02, this.cat.root.position.z + 0.1);
    this.shafts.forEach((m, i) => (m.material.opacity = 0.035 + 0.025 * Math.sin(t * 0.4 + i * 1.7)));

    this.cat.look = THREE.MathUtils.damp(this.cat.look, this.reduced ? 0 : -this.parallax.x * 0.05, 4, dt);
    if (this.ghoul) this.ghoul.look = THREE.MathUtils.damp(this.ghoul.look, this.reduced ? 0 : this.parallax.x * 0.04, 3, dt);
    if (t > this.nextFidget) {
      this.nextFidget = t + 6 + Math.random() * 5;
      if (!this.listening && !this.reduced) this.fidget();
    }
    this.caster.update(t, dt);
    // The overlays stay in front of the camera wherever it drifts.
    for (const o of [this.flashPlane, this.dimPlane]) {
      o.visible = o.material.opacity > 0.002;
      o.position.set(this.camera.position.x, this.camera.position.y, this.camera.position.z - 1);
    }
    this.backdrop.update(this.camera, this.cat.root.position, this.reduced ? 0 : -this.parallax.x * 0.012 + Math.sin(t * 0.21) * 0.004);
    this.applyAuras();
    this.cat.update(t);
    this.ghoul?.update(t);
    this.friend?.update(t);
    for (const c of this.companions.values()) {
      c.update(t);
      // Never in battle, whatever tween is still running from the screen before (the ghoul needs the room).
      c.root.visible = this.mode !== "battle";
    }
    if (this.level > 0.15 && Math.random() < this.level * 0.6) {
      const tip = this.wandTip();
      this.particles.emit(tip, new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.6 + Math.random() * 0.6, 0), this.caster.color, 0.1, 0.7, 0.2);
    }
    this.particles.update(dt);
    this.composer.render(dt);
    this.watchPerformance(dt);
  }

  /** Drop bloom and resolution on slow devices so the mic and model keep up. */
  private watchPerformance(dt: number): void {
    if (this.lowQuality) return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 150) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes = [];
    if (avg > 1 / 32) {
      this.lowQuality = true;
      this.bloom.enabled = false;
      this.renderer.setPixelRatio(1);
      this.layout();
    }
  }

  // ---------------------------------------------------------------- actions

  setMood(name: keyof typeof MOODS | string, seconds = 1.2): void {
    const m = MOODS[name] ?? MOODS.dusk;
    const to = (c: THREE.Color, hex: string) => {
      const target = new THREE.Color(hex);
      gsap.to(c, { r: target.r, g: target.g, b: target.b, duration: seconds, ease: "sine.inOut" });
    };
    void this.backdrop.setMood(name, seconds);
    to(this.fog.color, m.fog);
    to(this.cat.material.uniforms.uTint.value, m.actor);
    if (this.ghoul) to(this.ghoul.material.uniforms.uTint.value, m.actor);
    for (const c of this.companions.values()) to(c.material.uniforms.uTint.value, m.actor);
    this.shafts.forEach((s) => to(s.material.color, m.shaft));
    to((this.flies.material as THREE.ShaderMaterial).uniforms.uColor.value, m.fly);
    this.actorTint = m.actor;
    to(this.auraCat.color, m.catAura[0]);
    to(this.auraFoe.color, m.foeAura[0]);
    gsap.to(this.auraCat, { strength: m.catAura[1], duration: seconds, ease: "sine.inOut" });
    gsap.to(this.auraFoe, { strength: m.foeAura[1], duration: seconds, ease: "sine.inOut" });
  }

  /** Put the level's aura on the wizard, her friends and the ghoul (friends get a softer one). */
  private applyAuras(): void {
    this.cat.aura.color.copy(this.auraCat.color);
    this.cat.aura.strength = this.auraCat.strength;
    for (const c of this.companions.values()) {
      c.aura.color.copy(this.auraCat.color);
      c.aura.strength = this.auraCat.strength * 0.7;
    }
    if (this.ghoul) {
      this.ghoul.aura.color.copy(this.auraFoe.color);
      this.ghoul.aura.strength = this.auraFoe.strength;
    }
  }
  private actorTint = MOODS.dusk.actor;
  /** 0.72 to 1: how far the friends stand from the wizard; on the title they tuck in closer so the group can stay big. */
  private spread = 1;

  setMode(mode: StageMode): void {
    this.mode = mode;
    this.applyMode(mode, 1.1);
  }

  private applyMode(mode: StageMode, seconds: number): void {
    const portrait = this.camera.aspect < 0.9;
    const cfg = {
      title: { catX: portrait ? 0 : -this.visW * 0.12, y: 1.9, lookY: portrait ? 1.0 : 1.7 },
      // Wizard and friends centred in the free space left of the level panel.
      map: { catX: -this.visW * 0.21, y: 2.3, lookY: 2.1 },
      battle: { catX: this.catHome.x, y: 1.7, lookY: portrait ? 0.4 : 0.75 },
    }[mode];
    let { y, lookY } = cfg;
    let scale = mode === "title" ? 1.4 : 1;
    if (this.area && mode !== "map") {
      // Put the feet just above the bottom of the free band and shrink the cast to fit in it.
      const h = window.innerHeight;
      const half = this.rig.z * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const feet = (this.area.bottom - 8) / h;
      lookY = (2 * feet - 1) * half;
      y = lookY + 0.8;
      const band = ((this.area.bottom - this.area.top) / h) * 2 * half;
      scale = THREE.MathUtils.clamp(band / 2.75, 0.45, mode === "title" ? 1.25 : 1.05);
    }
    // On a tall narrow screen the height is not the limit, the width is: keep the witch and the
    // ghoul small enough that there is open ground between them for spells and attacks.
    if (portrait && mode === "battle") scale = Math.min(scale, this.visW * 0.145);
    let catX = cfg.catX;
    this.spread = 1;
    if (mode === "title" && this.companionLimit !== null) ({ catX, scale } = this.fitBesideText(catX, scale));
    this.actorScale = scale;
    gsap.to(this.rig, { y, lookY, duration: seconds, ease: "power2.inOut", overwrite: "auto" });
    // overwrite: a refit (title text measured, friends added) can come while the mode's own move is still running.
    gsap.to(this.cat.root.position, { x: catX, duration: seconds, ease: "power2.inOut", overwrite: "auto" });
    for (const a of [this.cat, this.ghoul, this.friend])
      if (a) gsap.to(a.root.scale, { x: scale, y: scale, z: scale, duration: seconds, ease: "power2.inOut", overwrite: "auto" });
    gsap.to(this.ring.scale, { x: 2.6 * scale, y: 2.6 * scale, duration: seconds, overwrite: "auto" });
    if (this.ghoul) gsap.to(this.ghoul.root.position, { x: this.ghoulHome.x, duration: seconds, ease: "power2.inOut" });
    this.catTargetX = catX;
    this.placeCompanions(catX, scale, seconds);
  }

  /**
   * Title screen with the text on the right: fit the wizard and the friends, as one
   * group, between the left edge and the text. Slide the group left first; shrink it
   * only when sliding is not enough. Measured at the wizard's depth (the friends stand
   * a bit behind, so they come out slightly narrower: a small safety margin).
   */
  private fitBesideText(catX: number, scale: number): { catX: number; scale: number } {
    const halfW = this.visW / 2;
    const limitX = ((this.companionLimit! / window.innerWidth) * 2 - 1) * halfW;
    const leftX = -halfW + 0.15;
    const catHalf = this.cat.width / 2;
    const bunny = this.companions.get("bunny");
    const fox = this.companions.get("fox");
    const room = limitX - leftX;
    this.spread = 1;
    if (room <= 0) return { catX, scale };
    const extent = (k: number) => ({
      right: Math.max(catHalf, bunny ? COMPANION_X.bunny * k + bunny.width / 2 : 0),
      left: Math.max(catHalf, fox ? -COMPANION_X.fox * k + fox.width / 2 : 0),
    });
    // Friends stand closer (down to 72%) before the whole group has to shrink: the wizard stays about as big as when she is alone.
    let k = 1;
    while (k > 0.72 && room / (extent(k).left + extent(k).right) < scale) k -= 0.05;
    this.spread = k;
    const { left, right } = extent(k);
    scale = Math.max(0.55, Math.min(scale, room / (left + right)));
    // With friends the group sits a little further right (the clamp below still keeps it clear of the text).
    if (bunny || fox) catX += this.visW * 0.07;
    catX = Math.max(Math.min(catX, limitX - right * scale), leftX + left * scale);
    return { catX, scale };
  }

  /** Friends side by side with the wizard, slightly behind; not in battle, where the ghoul needs the room. */
  private placeCompanions(catX: number, scale: number, seconds: number): void {
    const show = this.mode !== "battle";
    for (const [kind, a] of this.companions) {
      gsap.killTweensOf(a.root.position);
      // Keep the whole friend on screen: on a narrow (phone) screen they tuck in behind the wizard.
      const edge = ((this.visW / 2) * (this.rig.z - COMPANION_Z[kind])) / this.rig.z - (a.width / 2 + 0.1) * scale;
      // Spacing is measured on screen at the wizard's depth; the friends stand a bit
      // behind, so push their x out by the depth ratio to keep the same gap anywhere.
      const depth = (this.rig.z - COMPANION_Z[kind]) / this.rig.z;
      const x = THREE.MathUtils.clamp((catX + COMPANION_X[kind] * this.spread * scale) * depth, -edge, edge);
      gsap.to(a.root.position, { x, duration: seconds, ease: "power2.inOut" });
      // overwrite: a refit fired on the way out of a screen (title cleanup) must not win over the next mode,
      // or the friends fade back in, full size, during battle.
      gsap.to(a.root.scale, { x: scale, y: scale, z: scale, duration: seconds, ease: "power2.inOut", overwrite: "auto" });
      gsap.to(a, { opacity: show ? 1 : 0, duration: show ? 0.6 : 0.3, overwrite: "auto" });
    }
  }

  /** The friends freed so far; new ones fade in with a little hop. */
  setCompanions(kinds: ("bunny" | "fox")[]): void {
    if (!this.cat) return;
    for (const [kind, a] of this.companions)
      if (!kinds.includes(kind)) {
        this.companions.delete(kind);
        this.removeActor(a);
      }
    for (const kind of kinds) {
      if (this.companions.has(kind)) continue;
      const a = new Actor(this.tex.get(`friend_${kind}`)!, this.glow, { height: COMPANION_HEIGHT, sway: 0.03, breath: 0.03, groundCut: false, phase: kind === "fox" ? 1.7 : 0.6 });
      a.setFace(FRIEND_FACES[kind]);
      a.root.position.set(this.catTargetX + COMPANION_X[kind] * this.spread * this.actorScale, 0, COMPANION_Z[kind]);
      a.material.uniforms.uTint.value.set(this.actorTint);
      a.root.scale.setScalar(this.actorScale);
      a.opacity = this.mode === "battle" ? 0 : 1;
      a.dissolve = 1;
      this.companions.set(kind, a);
      this.scene.add(a.root);
      gsap.to(a, { dissolve: 0, duration: 0.9, ease: "power2.out" });
      gsap
        .timeline({ delay: 0.5 })
        .to(a, { lift: 0.5, squash: -0.1, duration: 0.25, ease: "power2.out" })
        .to(a, { lift: 0, squash: 0.12, duration: 0.22, ease: "power2.in" })
        .to(a, { squash: 0, duration: 0.25, ease: "back.out(3)" });
    }
    // The group changed: refit it (the title screen fits wizard and friends together).
    this.applyMode(this.mode, 1.1);
  }

  /** Tell the stage which part of a small screen is not covered by UI (null: default framing). */
  setArea(area: { top: number; bottom: number } | null): void {
    const same = this.area?.top === area?.top && this.area?.bottom === area?.bottom;
    if (same) return;
    this.area = area;
    if (this.cat) this.applyMode(this.mode, 0.6);
  }

  /** Keep the wizard and friends left of this screen x (px), where the title text starts; null lifts the limit. */
  setCompanionLimit(px: number | null): void {
    if (px === this.companionLimit) return;
    this.companionLimit = px;
    // Only the title screen uses the limit; leaving it must not disturb the next screen.
    if (this.cat && this.mode === "title") this.applyMode(this.mode, 0.6);
  }

  setListening(on: boolean): void {
    this.listening = on;
    gsap.to(this.ring.material.uniforms.uOn, { value: on ? 1 : 0, duration: on ? 0.35 : 0.6, ease: "power2.out" });
    // Listening: the wizard stands tall and tips its head toward the voice.
    gsap.to(this.cat, { squash: on ? -0.03 : 0, tilt: on ? -0.07 : 0, duration: 0.45, ease: "back.out(2)" });
    if (!on) this.level = 0;
  }

  setLevel(level: number): void {
    this.level = level;
  }

  /**
   * A ghoul appears deep in the forest and hops toward the clearing: a real
   * walk through depth, so it grows as it comes closer.
   */
  async summonGhoul(index: number): Promise<void> {
    this.removeActor(this.ghoul);
    const tex = this.tex.get(`ghoul_${index}`)!;
    const img = tex.image as { width: number; height: number };
    const g = new Actor(tex, this.glow, { height: img.height / img.width > 1.6 ? 2.3 : 1.9, sway: 0.03, breath: 0.03, hover: 0.25, groundCut: false });
    const start = this.ghoulHome.clone().add(new THREE.Vector3(1.6, 0, -9));
    g.root.position.copy(start);
    g.material.uniforms.uTint.value.set(this.actorTint);
    g.root.scale.setScalar(this.actorScale);
    g.dissolve = 1;
    this.ghoul = g;
    this.scene.add(g.root);
    const hops = this.reduced ? 1 : 5;
    const tl = gsap.timeline();
    tl.to(g, { dissolve: 0, duration: 0.7, ease: "power2.out" }, 0);
    for (let i = 1; i <= hops; i++) {
      const k = i / hops;
      const at = 0.35 + (i - 1) * 0.42;
      tl.to(g.root.position, { x: start.x + (this.ghoulHome.x - start.x) * k, z: start.z * (1 - k), duration: 0.42, ease: "power1.inOut" }, at)
        .to(g, { lift: 0.45, squash: -0.1, duration: 0.2, ease: "power2.out" }, at)
        .to(g, { lift: 0, squash: 0.12, duration: 0.2, ease: "power2.in" }, at + 0.2);
    }
    tl.to(g, { squash: 0, duration: 0.6, ease: "elastic.out(1, 0.4)" });
    await tl;
  }

  // ------------------------------------------------------------ spells

  /** The spell of this reading: its element colours the rune ring and the wand. */
  prepareSpell(spell: Spell): void {
    this.caster.prepare(spell);
    gsap.to(this.ring.material.uniforms.uColor.value, { ...rgb(this.caster.color), duration: 0.6 });
  }

  /** Reading starts: charge orb or shield appears, the ghoul gathers ice for defense spells. */
  beginSpell(): void {
    this.caster.begin();
  }

  /** A word was read clearly; f is the share of words lit so far. */
  chargeWord(f: number): void {
    const now = this.timer.getElapsed();
    const wait = Math.max(0, this.lastCastAt + 0.09 - now);
    this.lastCastAt = now + wait;
    gsap.delayedCall(wait, () => {
      this.caster.charge(f);
      this.particles.burst(this.wandTip(), this.caster.color, 10, 1.6, 0.14);
      gsap.fromTo(this.cat, { squash: 0.06 }, { squash: 0, duration: 0.35, ease: "back.out(3)" });
      // Tantangan Kilat: every clear word pushes the approaching ghoul back a little.
      if (this.ghoul && this.advance) this.pushBack(this.ghoul);
    });
  }

  /** Reading ended: the spell plays at strength `power` (0 to 1). */
  async releaseSpell(power: number): Promise<void> {
    this.ghoulStop();
    await this.caster.release(power);
  }

  /** A practice word was clear: a happy hop with sparks from the wand. */
  sparkle(): void {
    this.cheer();
    this.particles.burst(this.wandTip(), this.caster.color, 22, 2.4, 0.18);
  }

  hasGhoul(): boolean {
    return this.ghoul !== null;
  }

  private readonly anchor = new THREE.Vector3();

  /**
   * Screen point (CSS px) just above the ghoul's head, for UI that floats over
   * it, or null while there is no ghoul or it is mostly dissolved. Taken from
   * the root, not the body, so shakes and hops do not make the UI jitter.
   */
  ghoulAnchor(): { x: number; y: number } | null {
    const g = this.ghoul;
    if (!g || g.dissolve > 0.6) return null;
    const p = this.anchor.copy(g.root.position);
    // Top of the ghoul where it hovers right now, so the gap to the bar stays the same while it bobs.
    // 0.975: the ghoul art reads a little lower than its sprite edge; this matches the gap over the witch.
    p.y += (g.height * 0.975 + g.hoverNow) * g.root.scale.y;
    p.project(this.camera);
    return { x: ((p.x + 1) / 2) * window.innerWidth, y: ((1 - p.y) / 2) * window.innerHeight };
  }

  private readonly catPoint = new THREE.Vector3();

  /** Screen point (CSS px) just above the cat witch's hat, for UI that floats over her. */
  catAnchor(): { x: number; y: number } {
    const c = this.cat;
    const p = this.catPoint.copy(c.root.position);
    p.y += c.height * c.root.scale.y;
    p.project(this.camera);
    return { x: ((p.x + 1) / 2) * window.innerWidth, y: ((1 - p.y) / 2) * window.innerHeight };
  }

  /** Attack pose with a lunge; relaxes by itself after a moment. */
  private strike(): void {
    const cat = this.cat;
    this.castTimer?.kill();
    gsap.killTweensOf(cat, "squash,lean,shiftX");
    gsap
      .timeline()
      .to(cat, { squash: 0.13, lean: 0.09, shiftX: -0.12, duration: this.reduced ? 0 : 0.12, ease: "power2.out" })
      .call(() => this.setCatPose(CAT_ATTACK))
      .to(cat, { squash: -0.07, lean: -0.08, shiftX: 0.2, duration: 0.13, ease: "power4.out" })
      .to(cat, { squash: 0, lean: -0.03, shiftX: 0.18, duration: 0.25, ease: "power2.out" });
    this.castTimer = gsap.delayedCall(1.3, () => this.relax());
  }

  private pushBack(g: Actor): void {
    if (!this.advance) return;
    const back = Math.min(this.ghoulHome.x, g.root.position.x + 0.35);
    const left = this.advance.duration() - this.advance.time();
    this.advance.kill();
    g.root.position.x = back;
    this.advance = gsap.to(g.root.position, { x: this.cat.root.position.x + 1.7, duration: Math.max(0.5, left), ease: "none" });
    gsap.fromTo(g, { shiftX: 0.3 }, { shiftX: 0, duration: 0.5, ease: "power3.out" });
  }

  private relax(): void {
    const cat = this.cat;
    gsap
      .timeline()
      .to(cat, { squash: 0.09, duration: 0.09, ease: "power2.in" })
      .call(() => this.setCatPose(CAT_READY))
      .to(cat, { squash: 0, lean: 0, shiftX: 0, duration: 0.55, ease: "elastic.out(1, 0.55)" });
  }

  private pose: Pose = CAT_READY;

  private setCatPose(pose: Pose): void {
    this.pose = pose;
    this.cat.setPose(this.tex.get(pose.texture)!, pose);
  }

  private wandTip(): THREE.Vector3 {
    return this.cat.pointAt(this.pose.wand[0], this.pose.wand[1]);
  }

  /** A word the model did not hear clearly: the ghoul taunts, no punishment. */
  missWord(): void {
    const g = this.ghoul;
    if (!g) return;
    this.particles.burst(g.pointAt(0.5, 0.85), AMBER, 10, 1.2, 0.16);
    this.taunt(g);
  }

  /** The ghoul hops and wiggles. Used for misses and as an idle taunt. */
  private taunt(g: Actor): void {
    gsap.killTweensOf(g, "lift,squash,lean");
    gsap
      .timeline()
      .to(g, { lift: 0.35, squash: -0.08, duration: 0.18, ease: "power2.out" })
      .to(g, { lift: 0, squash: 0.1, duration: 0.2, ease: "power2.in" })
      .to(g, { squash: 0, duration: 0.4, ease: "elastic.out(1, 0.4)" })
      .fromTo(g, { lean: 0.12 }, { lean: 0, duration: 0.6, ease: "elastic.out(1, 0.3)" }, 0);
  }

  /** The ghoul dissolves into light and its soul floats up. */
  async banishGhoul(): Promise<void> {
    const g = this.ghoul;
    if (!g) return;
    const center = g.pointAt(0.5, 0.5);
    gsap.to(this.cat, { lift: 0.5, duration: 0.25, ease: "power2.out", yoyo: true, repeat: 1 });
    const souls = gsap.to({}, {
      duration: 1.4,
      onUpdate: () => {
        for (let k = 0; k < 3; k++) {
          const p = center.clone().add(new THREE.Vector3((Math.random() - 0.5) * g.width, (Math.random() - 0.5) * g.height * 0.8, 0));
          this.particles.emit(p, new THREE.Vector3(0, 1.2 + Math.random(), 0), Math.random() < 0.5 ? GOLD : MINT, 0.16, 1.1, 0.4);
        }
      },
    });
    await gsap
      .timeline()
      .to(g, { flash: 1, duration: 0.15 })
      .to(g, { dissolve: 1.05, duration: 1.4, ease: "power1.in" }, 0.1)
      .to(g, { lift: 0.6, duration: 1.4, ease: "power1.in" }, 0.1);
    souls.kill();
    this.removeActor(g);
    this.ghoul = null;
  }

  /** End of a run with the ghoul still standing: it hops back into the forest and fades. */
  async ghoulFlee(): Promise<void> {
    const g = this.ghoul;
    if (!g) return;
    this.ghoulStop();
    this.ghoul = null;
    gsap.killTweensOf(g);
    const from = g.root.position.clone();
    const hops = this.reduced ? 1 : 3;
    const tl = gsap.timeline();
    for (let i = 1; i <= hops; i++) {
      const at = (i - 1) * 0.36;
      tl.to(g.root.position, { x: from.x + 0.9 * i, z: from.z - 2.4 * i, duration: 0.36, ease: "power1.inOut" }, at)
        .to(g, { lift: 0.4, squash: -0.1, duration: 0.18, ease: "power2.out" }, at)
        .to(g, { lift: 0, squash: 0.1, duration: 0.18, ease: "power2.in" }, at + 0.18);
    }
    tl.to(g, { dissolve: 1.05, duration: 0.6, ease: "power1.in" }, hops * 0.36 - 0.3);
    await tl;
    this.removeActor(g);
  }

  private advance: gsap.core.Tween | null = null;
  private hop: gsap.core.Tween | null = null;

  /** Tantangan Kilat: the ghoul walks toward the wizard for `seconds`. */
  ghoulAdvance(seconds: number): void {
    const g = this.ghoul;
    if (!g) return;
    this.ghoulStop();
    this.advance = gsap.to(g.root.position, { x: this.cat.root.position.x + 1.7, duration: seconds, ease: "none" });
    if (!this.reduced) this.hop = gsap.to(g, { lift: 0.22, duration: 0.24, yoyo: true, repeat: -1, ease: "sine.inOut" });
  }

  ghoulStop(): void {
    this.advance?.kill();
    this.hop?.kill();
    this.advance = null;
    this.hop = null;
    if (this.ghoul) this.ghoul.lift = 0;
  }

  /** Back to its spot after a challenge. */
  ghoulRetreat(): void {
    this.ghoulStop();
    if (this.ghoul) gsap.to(this.ghoul.root.position, { x: this.ghoulHome.x, duration: 0.9, ease: "power2.out" });
  }

  /** Time ran out: the ghoul bumps the wizard, who wobbles but stays on his feet. */
  ghoulBump(): void {
    const g = this.ghoul;
    this.ghoulStop();
    if (!g) return;
    gsap.fromTo(this.cat, { lean: 0.28, squash: 0.16 }, { lean: 0, squash: 0, duration: 0.9, ease: "elastic.out(1, 0.35)" });
    this.particles.burst(this.cat.pointAt(0.6, 0.6), AMBER, 12, 1.6, 0.16);
    this.shake(0.08);
    gsap.delayedCall(0.9, () => this.ghoulRetreat());
  }

  /** The ghoul survived: it lunges at the cat witch and hurts her, then goes back. */
  ghoulAttack(): void {
    const g = this.ghoul;
    if (!g) return;
    this.ghoulStop();
    gsap.killTweensOf(g, "lift,squash,lean");
    gsap.killTweensOf(g.root.position);
    gsap
      .timeline()
      .to(g.root.position, { x: this.cat.root.position.x + 1.7, duration: this.reduced ? 0 : 0.35, ease: "power3.in" })
      .call(() => {
        gsap.fromTo(this.cat, { lean: 0.28, squash: 0.16 }, { lean: 0, squash: 0, duration: 0.9, ease: "elastic.out(1, 0.35)" });
        this.particles.burst(this.cat.pointAt(0.6, 0.6), AMBER, 14, 1.8, 0.17);
        this.shake(0.1);
      })
      .to(g.root.position, { x: this.ghoulHome.x, duration: this.reduced ? 0 : 0.55, ease: "power2.out" }, "+=0.15");
  }

  /**
   * The witch ran out of HP: she flinches back with her eyes shut, trembles a moment, then
   * rises a little and dissolves into golden sparks, the way a ghoul does. The run is lost.
   * No squash or stretch (they warp the flat sprite). `onVanish` fires as she starts to fade.
   */
  async catFall(onVanish?: () => void): Promise<void> {
    const cat = this.cat;
    this.castTimer?.kill();
    gsap.killTweensOf(cat, "squash,lean,shiftX,tilt,lift,sink,shut,dissolve,flash,jitter");
    this.shake(0.12);
    this.particles.burst(cat.pointAt(0.5, 0.6), AMBER, 14, 1.8, 0.16);
    gsap.fromTo(cat, { flash: 0.8 }, { flash: 0, duration: this.reduced ? 0.15 : 0.25, ease: "power2.out" });
    cat.shut = 1;
    if (this.reduced) {
      onVanish?.();
      await gsap.to(cat, { dissolve: 1, duration: 0.5, ease: "power1.in" });
      return;
    }
    // Sparks rise from the body while it dissolves.
    const sparks = { t: 0 };
    const startSparks = () =>
      gsap.to(sparks, {
        t: 1,
        duration: 1.2,
        ease: "none",
        onUpdate: () => {
          const p = cat.pointAt(0.25 + Math.random() * 0.5, 0.15 + Math.random() * 0.7);
          this.particles.emit(p, new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.5 + Math.random() * 0.7, 0), AMBER, 0.14, 0.7, -0.3);
        },
      });
    await gsap
      .timeline()
      .to(cat, { lean: 0.14, shiftX: -0.1, duration: 0.22, ease: "power2.out" })
      .to(cat, { jitter: 0.025, lean: 0.08, shiftX: -0.06, duration: 0.3, ease: "sine.inOut" })
      .call(() => {
        cat.jitter = 0;
        onVanish?.();
        startSparks();
      })
      .to(cat, { dissolve: 1, lift: 0.55, lean: 0, shiftX: 0, duration: 1.1, ease: "power1.inOut" });
  }

  /** Back on her feet, for the next run. */
  catRecover(): void {
    const cat = this.cat;
    gsap.killTweensOf(cat, "dissolve,shut,flash,jitter");
    cat.jitter = 0;
    gsap.to(cat, { tilt: 0, squash: 0, lean: 0, sink: 0, lift: 0, shiftX: 0, duration: 0.5, ease: "back.out(2)" });
    // She forms again out of the same sparks.
    gsap.to(cat, { dissolve: 0, shut: 0, duration: 0.5, ease: "power2.out" });
  }

  /** The ghoul is weakened but stays; practise the amber words to finish it. */
  ghoulHolds(): void {
    const g = this.ghoul;
    if (!g) return;
    gsap.fromTo(g, { squash: -0.12 }, { squash: 0, duration: 0.9, ease: "elastic.out(1, 0.3)" });
  }

  async freeFriend(kind: "bunny" | "fox"): Promise<void> {
    this.removeActor(this.friend);
    const f = new Actor(this.tex.get(`friend_${kind}`)!, this.glow, { height: 1.7, sway: 0.03, breath: 0.03, groundCut: false });
    f.setFace(FRIEND_FACES[kind]);
    f.root.position.copy(this.ghoulHome);
    f.material.uniforms.uTint.value.set(this.actorTint);
    f.root.scale.setScalar(this.actorScale);
    f.dissolve = 1;
    this.friend = f;
    this.scene.add(f.root);
    await gsap.to(f, { dissolve: 0, duration: 0.9, ease: "power2.out" });
    gsap
      .timeline({ repeat: 2 })
      .to(f, { lift: 0.7, squash: -0.1, duration: 0.28, ease: "power2.out" })
      .to(f, { lift: 0, squash: 0.15, duration: 0.24, ease: "power2.in" })
      .to(f, { squash: 0, duration: 0.25, ease: "back.out(3)" });
    this.celebrate();
  }

  /** Leaving a reading: the ghoul fades back into the mist. */
  dismissGhoul(): void {
    this.caster.clear();
    this.dimPlane.material.opacity = 0;
    const g = this.ghoul;
    if (!g) return;
    this.ghoulStop();
    this.ghoul = null;
    gsap.killTweensOf(g);
    gsap.to(g, { dissolve: 1.05, duration: 0.5, ease: "power1.in", onComplete: () => this.removeActor(g) });
  }

  clearFriend(): void {
    const f = this.friend;
    if (!f) return;
    this.friend = null;
    gsap.to(f, { opacity: 0, duration: 0.5, onComplete: () => this.removeActor(f) });
  }

  celebrate(): void {
    const at = this.cat.pointAt(0.5, 1);
    const fountain = gsap.to({}, {
      duration: 1.2,
      onUpdate: () => {
        for (let k = 0; k < 4; k++) {
          const v = new THREE.Vector3((Math.random() - 0.5) * 3, 3 + Math.random() * 2.5, (Math.random() - 0.5) * 0.5);
          this.particles.emit(at, v, Math.random() < 0.7 ? GOLD : MINT, 0.18, 1.4, -4);
        }
      },
    });
    gsap.delayedCall(1.3, () => fountain.kill());
  }

  /** Little hop of joy, for button presses that start something. */
  cheer(): void {
    gsap.timeline().to(this.cat, { lift: 0.35, squash: -0.08, duration: 0.2, ease: "power2.out" }).to(this.cat, {
      lift: 0,
      squash: 0,
      duration: 0.45,
      ease: "bounce.out",
    });
  }

  private pick(): "cat" | "ghoul" | null {
    this.ray.setFromCamera(new THREE.Vector2(this.pointer.x, -this.pointer.y), this.camera);
    if (this.cat.hit(this.ray)) return "cat";
    if (this.ghoul && this.ghoul.dissolve === 0 && this.ghoul.hit(this.ray)) return "ghoul";
    return null;
  }

  /** Clicking a character: the cat hops with sparkles, the ghoul flinches. */
  private poke(who: "cat" | "ghoul" | null): void {
    if (!who) return;
    this.onPoke?.(who);
    if (who === "cat") {
      this.cheer();
      this.particles.burst(this.wandTip(), GOLD, 14, 1.8, 0.16);
    } else if (this.ghoul) {
      const g = this.ghoul;
      gsap.killTweensOf(g, "squash,lean");
      gsap.fromTo(g, { squash: 0.14, lean: -0.12 }, { squash: 0, lean: 0, duration: 0.6, ease: "elastic.out(1, 0.35)" });
    }
  }

  /** Idle life, always in the ready pose: look around, a little hop, or polish the wand. */
  private fidget(): void {
    if (this.ghoul && this.ghoul.dissolve === 0 && Math.random() < 0.35) {
      this.taunt(this.ghoul);
      return;
    }
    if (this.pose !== CAT_READY) return;
    const cat = this.cat;
    const pick = Math.random();
    if (pick < 0.4) {
      gsap
        .timeline()
        .to(cat, { tilt: 0.12, duration: 0.5, ease: "sine.inOut" })
        .to(cat, { tilt: -0.1, duration: 0.75, ease: "sine.inOut" }, "+=0.5")
        .to(cat, { tilt: 0, duration: 0.5, ease: "sine.inOut" }, "+=0.4");
    } else if (pick < 0.65) {
      this.cheer();
    } else {
      gsap
        .timeline()
        .to(cat, { tilt: -0.08, squash: -0.04, duration: 0.3, ease: "power2.out" })
        .call(() => this.particles.burst(this.wandTip(), GOLD, 10, 1.1, 0.12))
        .to(cat, { tilt: 0, squash: 0, duration: 0.7, ease: "elastic.out(1, 0.45)" }, "+=0.3");
    }
  }

  private shake(amount: number): void {
    if (this.reduced) return;
    gsap.fromTo(this.rig, { shakeX: amount, shakeY: -amount * 0.6 }, { shakeX: 0, shakeY: 0, duration: 0.35, ease: "elastic.out(1, 0.3)" });
  }

  private removeActor(a: Actor | null): void {
    if (!a) return;
    if (a === this.ghoul) this.ghoulStop();
    gsap.killTweensOf(a);
    this.scene.remove(a.root);
    a.dispose();
  }
}

/** A big plane kept just in front of the camera, for screen flashes and storms. */
function overlay(blending: THREE.Blending, order: number): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 6),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, blending, depthTest: false, depthWrite: false, fog: false }),
  );
  m.renderOrder = order;
  m.visible = false;
  m.frustumCulled = false;
  return m;
}

function rgb(c: THREE.Color): { r: number; g: number; b: number } {
  return { r: c.r, g: c.g, b: c.b };
}
