/** Effect pictures from public/assets/efek/, shown as sprites facing the camera. */
import gsap from "gsap";
import * as THREE from "three";
import type { Scope } from "./scope";

export const ART_NAMES = [
  "golden_sun/efek",
  "stones_crush/batu",
  "stones_wall/tembok",
  "umum/bunga_pink",
  "umum/bunga_kuning",
  "umum/bunga_ungu",
  "umum/daun",
] as const;

export type ArtName = (typeof ART_NAMES)[number];

const textures = new Map<ArtName, THREE.Texture>();
let loading: Promise<void> | null = null;

export function loadArt(): Promise<void> {
  loading ??= Promise.all(
    ART_NAMES.map(async (n) => {
      const t = await new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}assets/efek/${n}.png`);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      textures.set(n, t);
    }),
  ).then(() => undefined);
  return loading;
}

/**
 * A picture sprite. `anchor` (u, v from the bottom left) sits at the position
 * and is the point it turns and scales around. Order 7 and up draws in front
 * of the characters.
 */
export class Pic extends THREE.Group {
  readonly sprite: THREE.Sprite;
  private readonly fullHeight: number;
  private alphaValue = 1;
  private revealValue = 1;
  private ownMap = false;

  constructor(name: ArtName, height: number, anchor: [number, number] = [0.5, 0.5], order = 7) {
    super();
    const tex = textures.get(name);
    if (!tex) throw new Error(`Effect picture not loaded: ${name}`);
    const img = tex.image as { width: number; height: number };
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, fog: false });
    this.sprite = new THREE.Sprite(mat);
    this.sprite.center.set(anchor[0], anchor[1]);
    this.sprite.scale.set((height * img.width) / img.height, height, 1);
    this.sprite.renderOrder = order;
    this.fullHeight = height;
    this.add(this.sprite);
  }

  get alpha(): number {
    return this.alphaValue;
  }
  set alpha(v: number) {
    this.alphaValue = v;
    this.sprite.material.opacity = THREE.MathUtils.clamp(v, 0, 1);
    this.sync();
  }

  /** Turn in the screen plane, in radians. */
  get turn(): number {
    return this.sprite.material.rotation;
  }
  set turn(v: number) {
    this.sprite.material.rotation = v;
  }

  /** Share of the picture shown from its top, 0 to 1: it rises out of the ground. */
  get reveal(): number {
    return this.revealValue;
  }
  set reveal(v: number) {
    const r = THREE.MathUtils.clamp(v, 0, 1);
    this.revealValue = r;
    const mat = this.sprite.material;
    if (!this.ownMap) {
      // The crop needs its own uv transform; the image stays shared.
      const map = mat.map!.clone();
      mat.map = map;
      mat.addEventListener("dispose", () => map.dispose());
      this.ownMap = true;
    }
    mat.map!.repeat.y = r;
    mat.map!.offset.y = 1 - r;
    this.sprite.scale.y = this.fullHeight * r;
    this.sync();
  }

  private sync(): void {
    this.sprite.visible = this.alphaValue > 0.001 && this.revealValue > 0.001;
  }
}

export function place(fx: Scope, name: ArtName, at: THREE.Vector3, height: number, anchor?: [number, number], order?: number): Pic {
  const p = fx.add(new Pic(name, height, anchor, order));
  p.position.copy(at);
  return p;
}

export function tween(target: gsap.TweenTarget, vars: gsap.TweenVars): Promise<void> {
  return new Promise((resolve) => void gsap.to(target, { ...vars, onComplete: () => resolve() }));
}
