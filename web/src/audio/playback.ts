/**
 * Plays a recorded turn back on this device. One clip at a time: starting a
 * clip stops the one before, and a new listening turn stops playback first so
 * the mic never hears the player's own recording.
 */
import { CLIP_RATE } from "./clip";

let ctx: AudioContext | null = null;
let current: { src: AudioBufferSourceNode; done: () => void } | null = null;

export interface PlayHandlers {
  /** Called every frame with 0..1 while the clip plays. */
  progress(p: number): void;
  /** Called once when the clip ends or is stopped. */
  end(): void;
}

export const playback = {
  play(samples: Float32Array, on: PlayHandlers): void {
    playback.stop();
    if (samples.length === 0) return on.end();
    ctx ??= new AudioContext();
    void ctx.resume();
    const c = ctx;
    const buf = c.createBuffer(1, samples.length, CLIP_RATE);
    buf.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    const src = c.createBufferSource();
    src.buffer = buf;
    src.connect(c.destination);
    const t0 = c.currentTime;
    let raf = 0;
    const tick = () => {
      on.progress(Math.min(1, (c.currentTime - t0) / buf.duration));
      raf = requestAnimationFrame(tick);
    };
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(raf);
      if (current?.src === src) current = null;
      on.end();
    };
    src.onended = done;
    current = { src, done };
    src.start();
    raf = requestAnimationFrame(tick);
  },

  stop(): void {
    if (!current) return;
    const { src, done } = current;
    current = null;
    try {
      src.stop();
    } catch {
      // Already stopped.
    }
    done();
  },
};
