import { describe, expect, it } from "vitest";
import { Resampler } from "../src/audio/resample";

function tone(freq: number, rate: number, seconds: number): Float32Array {
  return Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => 0.5 * Math.sin((2 * Math.PI * freq * i) / rate));
}

function runInChunks(r: Resampler, x: Float32Array, chunk: number): Float32Array {
  const parts: number[] = [];
  for (let i = 0; i < x.length; i += chunk) parts.push(...r.process(x.subarray(i, i + chunk)));
  return Float32Array.from(parts);
}

const rms = (x: Float32Array) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);

describe("Resampler 48 kHz to 16 kHz", () => {
  it("keeps a 440 Hz tone at the same level and length", () => {
    const out = runInChunks(new Resampler(48000, 16000), tone(440, 48000, 1), 128);
    expect(Math.abs(out.length - 16000)).toBeLessThan(40);
    const mid = out.subarray(1000, 15000);
    expect(rms(mid)).toBeCloseTo(0.5 / Math.SQRT2, 2);
    const ref = tone(440, 16000, 1).subarray(1000, 15000);
    let err = 0;
    mid.forEach((v, i) => (err = Math.max(err, Math.abs(v - ref[i]))));
    expect(err).toBeLessThan(0.01);
  });

  it("removes a tone above the new Nyquist instead of aliasing it", () => {
    const out = runInChunks(new Resampler(48000, 16000), tone(12000, 48000, 1), 480);
    expect(rms(out.subarray(1000, 15000))).toBeLessThan(0.01);
  });

  it("passes 16 kHz audio through unchanged", () => {
    const x = tone(300, 16000, 0.1);
    expect(new Resampler(16000, 16000).process(x)).toEqual(x);
  });
});
