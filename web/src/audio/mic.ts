/**
 * Continuous mic capture in the browser. Audio never leaves the device: blocks
 * are resampled to 16 kHz here and handed to the local ASR worker.
 */
import workletUrl from "./capture.worklet.ts?worker&url";
import { Resampler } from "./resample";

export type MicListener = (samples16k: Float32Array, level: number, at: number) => void;

export type MicError = "denied" | "no-device" | "unsupported";

export class Mic {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private resampler: Resampler | null = null;
  private listener: MicListener | null = null;

  get active(): boolean {
    return this.ctx !== null;
  }

  /** Ask for the mic once and keep it open, so each reading starts instantly. */
  async open(): Promise<void> {
    if (this.ctx) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === "undefined") throw micError("unsupported");
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: false, autoGainControl: true },
      });
    } catch (e) {
      const name = (e as DOMException).name;
      throw micError(name === "NotFoundError" || name === "OverconstrainedError" ? "no-device" : "denied");
    }
    const ctx = new AudioContext();
    await ctx.audioWorklet.addModule(workletUrl);
    const source = ctx.createMediaStreamSource(this.stream);
    const node = new AudioWorkletNode(ctx, "capture-processor", { numberOfInputs: 1, numberOfOutputs: 0 });
    this.resampler = new Resampler(ctx.sampleRate, 16000);
    node.port.onmessage = (ev: MessageEvent<{ samples: Float32Array }>) => {
      const x = ev.data.samples;
      let sum = 0;
      for (let i = 0; i < x.length; i++) sum += x[i] * x[i];
      const level = Math.min(1, Math.sqrt(sum / x.length) * 6);
      const y = this.resampler!.process(x);
      this.listener?.(y, level, performance.now());
    };
    source.connect(node);
    this.ctx = ctx;
    this.node = node;
  }

  /** Route audio to `fn` until `stop()`. Resumes the context after a user gesture. */
  async listen(fn: MicListener): Promise<void> {
    await this.open();
    await this.ctx!.resume();
    this.listener = fn;
  }

  stop(): void {
    this.listener = null;
  }

  close(): void {
    this.listener = null;
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close();
    this.ctx = null;
    this.node = null;
    this.stream = null;
  }
}

function micError(kind: MicError): Error & { kind: MicError } {
  return Object.assign(new Error(`mic: ${kind}`), { kind });
}
