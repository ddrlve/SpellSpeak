/**
 * Streaming windowed sinc resampler, used to turn the mic rate (often 48 kHz)
 * into the 16 kHz the model expects. The low pass cutoff sits just under the
 * target Nyquist so no aliasing lands in the speech band.
 */
const HALF_TAPS = 16;

export class Resampler {
  private readonly ratio: number;
  private readonly cutoff: number;
  private readonly radius: number;
  private buf = new Float32Array(0);
  /** Absolute source index of buf[0]. */
  private bufStart = 0;
  /** Absolute source position of the next output sample. */
  private pos = 0;

  readonly fromRate: number;
  readonly toRate: number;

  constructor(fromRate: number, toRate: number) {
    this.fromRate = fromRate;
    this.toRate = toRate;
    this.ratio = fromRate / toRate;
    this.cutoff = Math.min(1, toRate / fromRate) * 0.94;
    this.radius = Math.ceil(HALF_TAPS / this.cutoff);
  }

  process(input: Float32Array): Float32Array {
    if (this.fromRate === this.toRate) return input.slice();
    const merged = new Float32Array(this.buf.length + input.length);
    merged.set(this.buf);
    merged.set(input, this.buf.length);
    this.buf = merged;
    const end = this.bufStart + this.buf.length;
    const out: number[] = [];
    while (Math.floor(this.pos) + this.radius < end) {
      out.push(this.sampleAt(this.pos));
      this.pos += this.ratio;
    }
    const keepFrom = Math.max(0, Math.floor(this.pos) - this.radius - this.bufStart);
    this.buf = this.buf.slice(keepFrom);
    this.bufStart += keepFrom;
    return Float32Array.from(out);
  }

  private sampleAt(t: number): number {
    const c = this.cutoff;
    const first = Math.floor(t) - this.radius + 1;
    let acc = 0;
    for (let k = first; k <= Math.floor(t) + this.radius; k++) {
      const i = k - this.bufStart;
      if (i < 0 || i >= this.buf.length) continue;
      const x = t - k;
      const sinc = x === 0 ? 1 : Math.sin(Math.PI * c * x) / (Math.PI * c * x);
      const win = 0.5 + 0.5 * Math.cos((Math.PI * x) / (this.radius + 1));
      acc += this.buf[i] * c * sinc * win;
    }
    return acc;
  }
}
