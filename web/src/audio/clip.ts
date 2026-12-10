/**
 * The player's own voice from one reading turn, kept in memory only (never
 * saved, never sent) so it can be played back on the result sheet.
 */

export const CLIP_RATE = 16000;

/** Collects the 16 kHz mic blocks of one turn. Blocks are copied: the originals go to the ASR worker. */
export class ClipRecorder {
  private chunks: Float32Array[] = [];
  private length = 0;

  push(samples: Float32Array): void {
    this.chunks.push(samples.slice());
    this.length += samples.length;
  }

  take(): Float32Array {
    const out = new Float32Array(this.length);
    let at = 0;
    for (const c of this.chunks) {
      out.set(c, at);
      at += c.length;
    }
    this.chunks = [];
    this.length = 0;
    return out;
  }
}

/**
 * Cuts the quiet start and end of a turn (the wait before speaking, the pause
 * before the turn ended) and keeps `padMs` of air around the voice. A window
 * counts as voice when its loudness is above a share of the loudest window.
 * Returns an empty clip when nothing stands out from the noise.
 */
export function trimSilence(x: Float32Array, rate = CLIP_RATE, padMs = 200): Float32Array {
  const win = Math.round(rate * 0.02);
  const n = Math.floor(x.length / win);
  if (n === 0) return new Float32Array(0);
  const rms = new Float32Array(n);
  let peak = 0;
  for (let w = 0; w < n; w++) {
    let sum = 0;
    for (let i = w * win; i < (w + 1) * win; i++) sum += x[i] * x[i];
    rms[w] = Math.sqrt(sum / win);
    peak = Math.max(peak, rms[w]);
  }
  const floor = Math.max(0.004, peak * 0.12);
  let first = 0;
  while (first < n && rms[first] < floor) first++;
  if (first === n) return new Float32Array(0);
  let last = n - 1;
  while (last > first && rms[last] < floor) last--;
  const pad = Math.round((rate * padMs) / 1000);
  const start = Math.max(0, first * win - pad);
  const end = Math.min(x.length, (last + 1) * win + pad);
  return x.slice(start, end);
}
