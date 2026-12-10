/** Main thread handle for the ASR worker. One reading at a time. */
import AsrWorker from "./asr.worker.ts?worker";
import { modelBase } from "./models";
import type { FromWorker } from "./protocol";

export interface Partial {
  text: string;
  trailingBlankFrames: number;
  /** Time from the newest audio block reaching the main thread to this update, in ms. */
  lagMs: number;
  backlogMs: number;
}

export interface Final {
  text: string;
  audioSeconds: number;
  computeMs: number;
}

export interface AsrHandlers {
  onPartial(p: Partial): void;
  onFinal(f: Final): void;
  onError(message: string): void;
}

export class Asr {
  private readonly worker = new AsrWorker();
  private handlers: AsrHandlers | null = null;
  private loading: Promise<{ threads: number; loadMs: number }> | null = null;
  private lastText = "";

  constructor() {
    this.worker.onmessage = (ev: MessageEvent<FromWorker>) => this.route(ev.data);
  }

  private progressFn: ((loaded: number, total: number) => void) | null = null;
  private readyFn: ((v: { threads: number; loadMs: number }) => void) | null = null;
  private failFn: ((e: Error) => void) | null = null;

  load(onProgress: (loaded: number, total: number) => void): Promise<{ threads: number; loadMs: number }> {
    this.progressFn = onProgress;
    this.loading ??= new Promise((resolve, reject) => {
      this.readyFn = resolve;
      this.failFn = reject;
      this.worker.postMessage({ type: "load", base: modelBase() });
    });
    return this.loading;
  }

  /** Start a turn. `hotwords` (the words of the line on screen) bias the search toward them. */
  start(handlers: AsrHandlers, hotwords?: string[]): void {
    this.handlers = handlers;
    this.lastText = "";
    this.worker.postMessage({ type: "start", hotwords });
  }

  push(samples: Float32Array, at: number): void {
    this.worker.postMessage({ type: "audio", samples, at }, [samples.buffer]);
  }

  finish(): void {
    this.worker.postMessage({ type: "finish" });
  }

  /** Drop the current reading without a result. */
  cancel(): void {
    this.handlers = null;
  }

  private route(m: FromWorker): void {
    switch (m.type) {
      case "progress":
        this.progressFn?.(m.loaded, m.total);
        break;
      case "ready":
        this.readyFn?.({ threads: m.threads, loadMs: m.loadMs });
        this.readyFn = null;
        this.failFn = null;
        break;
      case "partial": {
        const changed = m.text !== this.lastText;
        this.lastText = m.text;
        this.handlers?.onPartial({
          text: m.text,
          trailingBlankFrames: m.trailingBlankFrames,
          lagMs: changed ? performance.now() - m.at : Number.NaN,
          backlogMs: m.backlogMs,
        });
        break;
      }
      case "final":
        this.handlers?.onFinal({ text: m.text, audioSeconds: m.audioSeconds, computeMs: m.computeMs });
        this.handlers = null;
        break;
      case "error":
        if (this.failFn) {
          this.failFn(new Error(m.message));
          this.readyFn = null;
          this.failFn = null;
          this.loading = null;
        } else {
          this.handlers?.onError(m.message);
          this.handlers = null;
        }
        break;
    }
  }
}
