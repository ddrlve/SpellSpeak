/**
 * What spell effects need from the stage, and a scope that tracks every object,
 * per-frame ticker and delay an effect creates, so leaving a reading in the
 * middle of a spell cleans up everything at once.
 */
import gsap from "gsap";
import type * as THREE from "three";
import type { Actor } from "../actor";
import type { Particles } from "../fx";
import { disposeTree } from "./kit";

export interface FxHost {
  readonly scene: THREE.Scene;
  readonly particles: Particles;
  readonly glow: THREE.Texture;
  readonly reduced: boolean;
  readonly cat: Actor;
  ghoul(): Actor | null;
  texture(name: string): THREE.Texture;
  wandTip(): THREE.Vector3;
  /** World units visible across the screen at z = 0, and the y just above the top edge. */
  view(): { width: number; top: number };
  shake(amount: number): void;
  /** Whole-screen additive flash that fades out. */
  flash(color: THREE.Color, amount: number, seconds?: number): void;
  /** Darken the whole screen (0 to 1) for storms. */
  dim(amount: number, seconds: number): void;
  /** Wizard snaps into the attack pose with a lunge, then relaxes by itself. */
  strike(): void;
}

type Ticker = (t: number, dt: number) => void;

export class Scope {
  private readonly objects = new Set<THREE.Object3D>();
  private readonly tickers = new Set<Ticker>();
  private readonly calls = new Set<gsap.core.Tween>();
  time = 0;

  readonly host: FxHost;

  constructor(host: FxHost) {
    this.host = host;
  }

  add<T extends THREE.Object3D>(o: T): T {
    this.objects.add(o);
    this.host.scene.add(o);
    return o;
  }

  drop(o: THREE.Object3D): void {
    if (!this.objects.delete(o)) return;
    gsap.killTweensOf(o);
    o.traverse((c) => {
      gsap.killTweensOf(c);
      gsap.killTweensOf(c.position);
      gsap.killTweensOf(c.scale);
      gsap.killTweensOf(c.rotation);
    });
    disposeTree(o);
  }

  /** Runs every frame until the returned function is called. */
  tick(fn: Ticker): () => void {
    this.tickers.add(fn);
    return () => this.tickers.delete(fn);
  }

  wait(seconds: number): Promise<void> {
    return new Promise((resolve) => {
      const call = gsap.delayedCall(seconds, () => {
        this.calls.delete(call);
        resolve();
      });
      this.calls.add(call);
    });
  }

  /** Runs fn for `seconds`, then stops. */
  during(seconds: number, fn: Ticker): Promise<void> {
    const off = this.tick(fn);
    return this.wait(seconds).then(() => void off());
  }

  update(t: number, dt: number): void {
    this.time = t;
    this.tickers.forEach((fn) => fn(t, dt));
  }

  clear(): void {
    this.calls.forEach((c) => c.kill());
    this.calls.clear();
    this.tickers.clear();
    [...this.objects].forEach((o) => this.drop(o));
  }
}
