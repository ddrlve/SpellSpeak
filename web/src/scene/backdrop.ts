/**
 * The painted background of a level. One picture per level fills the screen
 * and cross-fades when the level (mood) changes. It is attached to the camera,
 * so it always covers the view; where the picture sits is worked out from where
 * the wizard's feet are on screen, so the ground in the art stays under the
 * characters on every window size.
 */
import * as THREE from "three";
import gsap from "gsap";

/** One entry per mood name used by the stage; "dusk" (title) shows level 1. */
const FILE: Record<string, string> = { dusk: "c1", c1: "c1", c2: "c2", c3: "c3", c4: "c4" };

/**
 * Where the characters stand in each picture: the height (0 top, 1 bottom) of
 * the ground their feet should be on. Measured by eye on the art, so it is a
 * design value, not a measurement of anything.
 */
const FOOT: Record<string, number> = { c1: 0.66, c2: 0.68, c3: 0.8, c4: 0.76 };

/**
 * Extra picture below the art, as a share of its height, made of the bottom of the art
 * mirrored. The floor of these two levels starts low in the picture, so without it the
 * picture could not rise far enough to put the floor under the feet (it would end behind
 * the reading card). The mirrored part lies under the card and at its sides.
 */
const EXTEND: Record<string, number> = { c3: 0.4, c4: 0.5 };

const ASPECT = 1672 / 941;
/** The picture is drawn a little bigger than the screen so drift never shows an edge. */
const OVERSCAN = 1.05;
/** Distance in front of the camera (the camera's far plane is 100). */
const DEPTH = 60;

function plane(order: number): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false, fog: false }),
  );
  m.renderOrder = order;
  m.frustumCulled = false;
  m.visible = false;
  return m;
}

export class Backdrop {
  readonly group = new THREE.Group();
  /** The picture shown now, and the one fading in on top of it. */
  private readonly under = plane(-40);
  private readonly over = plane(-39);
  private readonly textures = new Map<string, THREE.Texture>();
  private readonly loading = new Map<string, Promise<THREE.Texture>>();
  private shown = "";
  private wanted = "";
  private fade: gsap.core.Tween | null = null;
  private foot = FOOT.c1;
  private readonly tmp = new THREE.Vector3();

  private readonly loader: THREE.TextureLoader;
  private readonly url: (name: string) => string;
  private readonly maxAnisotropy: number;

  constructor(loader: THREE.TextureLoader, url: (name: string) => string, maxAnisotropy: number) {
    this.loader = loader;
    this.url = url;
    this.maxAnisotropy = maxAnisotropy;
    this.group.add(this.under, this.over);
    this.group.position.z = -DEPTH;
  }

  private texture(key: string): Promise<THREE.Texture> {
    const cached = this.textures.get(key);
    if (cached) return Promise.resolve(cached);
    let p = this.loading.get(key);
    if (!p) {
      p = this.loader.loadAsync(this.url(`bg/${key}.webp`)).then((t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        const ext = EXTEND[key] ?? 0;
        t.userData.ext = ext;
        if (ext > 0) {
          t.wrapT = THREE.MirroredRepeatWrapping;
          t.repeat.set(1, 1 + ext);
          t.offset.set(0, -ext);
        }
        t.anisotropy = Math.min(4, this.maxAnisotropy);
        this.textures.set(key, t);
        return t;
      });
      this.loading.set(key, p);
    }
    return p;
  }

  /** Start loading every level picture in the background so a change of level never waits. */
  preload(): void {
    for (const key of new Set(Object.values(FILE))) void this.texture(key).catch(() => {});
  }

  /** Show the picture of this mood; `seconds` 0 swaps at once (used before the first frame). */
  async setMood(name: string, seconds = 1.2): Promise<void> {
    const key = FILE[name] ?? "c1";
    if (key === this.wanted) return;
    this.wanted = key;
    const tex = await this.texture(key);
    // Another mood was asked for while this one loaded: that one wins.
    if (key !== this.wanted) return;
    this.fade?.kill();
    this.fade = null;
    this.foot = FOOT[key];
    if (!this.shown || seconds <= 0) {
      this.show(this.under, tex);
      this.over.visible = false;
      this.shown = key;
      return;
    }
    // Whatever was fading in is now the base; the new picture fades in over it.
    if (this.over.visible && this.over.material.opacity > 0.5) this.under.material.map = this.over.material.map;
    this.over.material.map = tex;
    this.over.material.opacity = 0;
    this.over.material.needsUpdate = true;
    this.over.visible = true;
    this.fade = gsap.to(this.over.material, {
      opacity: 1,
      duration: seconds,
      ease: "sine.inOut",
      onComplete: () => {
        this.show(this.under, tex);
        this.over.visible = false;
        this.shown = key;
      },
    });
  }

  private show(m: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>, tex: THREE.Texture): void {
    m.material.map = tex;
    m.material.opacity = 1;
    m.material.needsUpdate = true;
    m.visible = true;
  }

  /**
   * Fit the picture to the view: it covers the screen whatever the window shape,
   * with its ground line under `feet` (a world point, the wizard's feet). `shift`
   * is a small sideways drift in screen widths.
   */
  update(camera: THREE.PerspectiveCamera, feet: THREE.Vector3, shift: number): void {
    camera.updateMatrixWorld();
    const feetY = this.tmp.copy(feet).project(camera).y;
    const halfH = DEPTH * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const viewH = halfH * 2;
    const viewW = viewH * camera.aspect;
    // Cover the view whichever way the window is shaped.
    const h = Math.max(viewH, viewW / ASPECT) * OVERSCAN;
    const w = h * ASPECT;
    // The picture's top edge, so its ground line lands on the feet; kept inside the
    // range where no edge of the picture shows.
    const wantedExt = (this.textures.get(this.wanted)?.userData.ext as number | undefined) ?? 0;
    const top = THREE.MathUtils.clamp(feetY * halfH + this.foot * h, halfH, h * (1 + wantedExt) - halfH);
    const maxX = (w - viewW) / 2;
    const x = THREE.MathUtils.clamp(shift * viewW, -maxX, maxX);
    for (const m of [this.under, this.over]) {
      // Each picture keeps its own extension, also while one fades into the other.
      const ext = (m.material.map?.userData.ext as number | undefined) ?? 0;
      const mh = h * (1 + ext);
      m.scale.set(w, mh, 1);
      m.position.set(x, top - mh / 2, 0);
    }
  }

  dispose(): void {
    this.fade?.kill();
    for (const t of this.textures.values()) t.dispose();
    for (const m of [this.under, this.over]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
