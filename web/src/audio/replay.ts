/**
 * Plays a WAV file into the game at real time speed instead of the mic.
 * Used for demos and tests without a microphone (?replay=/path/to.wav),
 * like `server.py --replay` in the Python backend.
 */
import { readWav } from "../asr/wav";
import { Resampler } from "./resample";
import type { MicListener } from "./mic";

const BLOCK_MS = 64;

export class WavReplay {
  private timer: number | null = null;
  private samples: Float32Array | null = null;
  private readonly url: string;

  constructor(url: string) {
    this.url = url;
  }

  get active(): boolean {
    return this.samples !== null;
  }

  async open(): Promise<void> {
    if (this.samples) return;
    const wav = readWav(await (await fetch(this.url)).arrayBuffer());
    this.samples = new Resampler(wav.sampleRate, 16000).process(wav.samples);
  }

  async listen(fn: MicListener): Promise<void> {
    await this.open();
    this.stop();
    const x = this.samples!;
    const step = Math.round((16000 * BLOCK_MS) / 1000);
    let i = 0;
    this.timer = window.setInterval(() => {
      const block = i < x.length ? x.slice(i, i + step) : new Float32Array(step);
      i += step;
      let sum = 0;
      for (const v of block) sum += v * v;
      fn(block, Math.min(1, Math.sqrt(sum / block.length) * 6), performance.now());
    }, BLOCK_MS);
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
  }
}
