/**
 * Streaming log mel filterbank, a port of the kaldi-native-fbank settings that
 * sherpa-onnx uses for the zipformer: 16 kHz, 25 ms window, 10 ms shift, povey
 * window, preemphasis 0.97, DC removal, 80 mel bins from 20 Hz to 7600 Hz,
 * no dither, snip_edges false. Input samples are floats in [-1, 1].
 *
 * Checked against kaldi_native_fbank in tests/fbank.test.ts.
 */

export const SAMPLE_RATE = 16000;
export const NUM_BINS = 80;
const FRAME_LEN = 400;
const FRAME_SHIFT = 160;
const FFT_SIZE = 512;
const PREEMPH = 0.97;
const LOW_FREQ = 20;
const HIGH_FREQ = SAMPLE_RATE / 2 - 400;
const EPS = 1.1920928955078125e-7;

const melScale = (hz: number) => 1127 * Math.log(1 + hz / 700);

const WINDOW = (() => {
  const w = new Float32Array(FRAME_LEN);
  const a = (2 * Math.PI) / (FRAME_LEN - 1);
  for (let i = 0; i < FRAME_LEN; i++) w[i] = Math.pow(0.5 - 0.5 * Math.cos(a * i), 0.85);
  return w;
})();

interface MelBin {
  start: number;
  weights: Float32Array;
}

const MEL_BANKS: MelBin[] = (() => {
  const numFftBins = FFT_SIZE / 2;
  const binWidth = SAMPLE_RATE / FFT_SIZE;
  const melLow = melScale(LOW_FREQ);
  const melHigh = melScale(HIGH_FREQ);
  const delta = (melHigh - melLow) / (NUM_BINS + 1);
  const banks: MelBin[] = [];
  for (let b = 0; b < NUM_BINS; b++) {
    const left = melLow + b * delta;
    const center = left + delta;
    const right = center + delta;
    const full = new Float32Array(numFftBins);
    let first = -1;
    let last = -1;
    for (let i = 0; i < numFftBins; i++) {
      const mel = melScale(binWidth * i);
      if (mel > left && mel < right) {
        full[i] = mel <= center ? (mel - left) / (center - left) : (right - mel) / (right - center);
        if (first < 0) first = i;
        last = i;
      }
    }
    banks.push({ start: first, weights: full.slice(first, last + 1) });
  }
  return banks;
})();

// Radix 2 FFT tables for FFT_SIZE.
const BITREV = (() => {
  const r = new Uint16Array(FFT_SIZE);
  const bits = Math.log2(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i++) {
    let x = i;
    let y = 0;
    for (let b = 0; b < bits; b++) {
      y = (y << 1) | (x & 1);
      x >>= 1;
    }
    r[i] = y;
  }
  return r;
})();
const COS = new Float64Array(FFT_SIZE / 2);
const SIN = new Float64Array(FFT_SIZE / 2);
for (let i = 0; i < FFT_SIZE / 2; i++) {
  COS[i] = Math.cos((2 * Math.PI * i) / FFT_SIZE);
  SIN[i] = -Math.sin((2 * Math.PI * i) / FFT_SIZE);
}

/** Power spectrum (bins 0 .. FFT_SIZE/2 - 1) of a real frame padded to FFT_SIZE. */
function powerSpectrum(frame: Float64Array, re: Float64Array, im: Float64Array, out: Float64Array): void {
  for (let i = 0; i < FFT_SIZE; i++) {
    re[BITREV[i]] = frame[i];
    im[BITREV[i]] = 0;
  }
  for (let size = 2; size <= FFT_SIZE; size <<= 1) {
    const half = size >> 1;
    const step = FFT_SIZE / size;
    for (let start = 0; start < FFT_SIZE; start += size) {
      for (let k = 0; k < half; k++) {
        const c = COS[k * step];
        const s = SIN[k * step];
        const a = start + k;
        const b = a + half;
        const tr = re[b] * c - im[b] * s;
        const ti = re[b] * s + im[b] * c;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
  for (let i = 0; i < FFT_SIZE / 2; i++) out[i] = re[i] * re[i] + im[i] * im[i];
}

/** Online fbank for one utterance. Keeps all samples so edge reflection matches kaldi. */
export class OnlineFbank {
  private samples = new Float32Array(SAMPLE_RATE * 4);
  private numSamples = 0;
  private finished = false;
  private readonly frames: Float32Array[] = [];
  private readonly frame = new Float64Array(FFT_SIZE);
  private readonly re = new Float64Array(FFT_SIZE);
  private readonly im = new Float64Array(FFT_SIZE);
  private readonly power = new Float64Array(FFT_SIZE / 2);

  acceptWaveform(chunk: Float32Array): void {
    if (this.finished) throw new Error("OnlineFbank: input already finished");
    if (this.numSamples + chunk.length > this.samples.length) {
      const grown = new Float32Array(Math.max(this.samples.length * 2, this.numSamples + chunk.length));
      grown.set(this.samples.subarray(0, this.numSamples));
      this.samples = grown;
    }
    this.samples.set(chunk, this.numSamples);
    this.numSamples += chunk.length;
    this.compute();
  }

  inputFinished(): void {
    this.finished = true;
    this.compute();
  }

  get numFramesReady(): number {
    return this.frames.length;
  }

  getFrame(i: number): Float32Array {
    return this.frames[i];
  }

  private targetFrames(): number {
    const n = this.numSamples;
    let num = Math.floor((n + FRAME_SHIFT / 2) / FRAME_SHIFT);
    if (this.finished) return num;
    while (num > 0 && this.firstSample(num - 1) + FRAME_LEN > n) num--;
    return num;
  }

  private firstSample(f: number): number {
    return f * FRAME_SHIFT + FRAME_SHIFT / 2 - FRAME_LEN / 2;
  }

  private compute(): void {
    const target = this.targetFrames();
    while (this.frames.length < target) this.frames.push(this.computeFrame(this.frames.length));
  }

  private computeFrame(f: number): Float32Array {
    const n = this.numSamples;
    const w = this.frame;
    const start = this.firstSample(f);
    let mean = 0;
    for (let j = 0; j < FRAME_LEN; j++) {
      let s = start + j;
      if (s < 0) s = -s - 1;
      if (s >= n) s = 2 * n - 1 - s;
      w[j] = this.samples[s];
      mean += w[j];
    }
    mean /= FRAME_LEN;
    for (let j = 0; j < FRAME_LEN; j++) w[j] -= mean;
    for (let j = FRAME_LEN - 1; j > 0; j--) w[j] -= PREEMPH * w[j - 1];
    w[0] -= PREEMPH * w[0];
    for (let j = 0; j < FRAME_LEN; j++) w[j] *= WINDOW[j];
    w.fill(0, FRAME_LEN);
    powerSpectrum(w, this.re, this.im, this.power);
    const out = new Float32Array(NUM_BINS);
    for (let b = 0; b < NUM_BINS; b++) {
      const { start: s0, weights } = MEL_BANKS[b];
      let e = 0;
      for (let k = 0; k < weights.length; k++) e += weights[k] * this.power[s0 + k];
      out[b] = Math.log(Math.max(e, EPS));
    }
    return out;
  }
}
