/** Shared services and the screen router. */
import { Asr } from "./asr/client";
import { Mic } from "./audio/mic";
import { WavReplay } from "./audio/replay";
import type { AudioSource } from "./game/listen";
import { Stage } from "./scene/stage";

export type Screen = (root: HTMLElement) => (() => void) | void;

const replayUrl = new URLSearchParams(location.search).get("replay");

export interface ModelState {
  status: "loading" | "ready" | "failed";
  loaded: number;
  total: number;
  threads: number;
  loadMs: number;
  error: string;
}

class App {
  readonly stage: Stage;
  readonly asr = new Asr();
  readonly source: (AudioSource & { open(): Promise<void> }) = replayUrl ? new WavReplay(replayUrl) : new Mic();
  readonly replay = replayUrl !== null;
  readonly model: ModelState = { status: "loading", loaded: 0, total: 0, threads: 1, loadMs: 0, error: "" };
  private readonly modelListeners = new Set<() => void>();
  private cleanup: (() => void) | void = undefined;
  private readonly root: HTMLElement;

  constructor() {
    this.root = document.getElementById("ui")!;
    this.stage = new Stage(document.getElementById("scene") as HTMLCanvasElement);
  }

  loadModel(): void {
    this.model.status = "loading";
    this.model.error = "";
    this.notifyModel();
    this.asr
      .load((loaded, total) => {
        this.model.loaded = loaded;
        this.model.total = total;
        this.notifyModel();
      })
      .then(({ threads, loadMs }) => {
        Object.assign(this.model, { status: "ready", threads, loadMs });
        this.notifyModel();
      })
      .catch((e: Error) => {
        Object.assign(this.model, { status: "failed", error: e.message });
        this.notifyModel();
      });
  }

  onModel(fn: () => void): () => void {
    this.modelListeners.add(fn);
    fn();
    return () => this.modelListeners.delete(fn);
  }

  private notifyModel(): void {
    this.modelListeners.forEach((fn) => fn());
  }

  show(screen: Screen): void {
    if (typeof this.cleanup === "function") this.cleanup();
    const next = document.createElement("div");
    next.className = "screen";
    const old = [...this.root.children];
    this.root.append(next);
    this.cleanup = screen(next);
    for (const el of old) {
      el.classList.add("leaving");
      el.addEventListener("animationend", () => el.remove(), { once: true });
      window.setTimeout(() => el.remove(), 600);
    }
  }
}

export const app = new App();
