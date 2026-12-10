import { describe, expect, it } from "vitest";
import { CLIP_RATE, ClipRecorder, trimSilence } from "../src/audio/clip";

/** Synthetic test signal (not a recording): silence, a tone, silence. */
function signal(silentA: number, voiced: number, silentB: number): Float32Array {
  const x = new Float32Array(Math.round((silentA + voiced + silentB) * CLIP_RATE));
  const a = Math.round(silentA * CLIP_RATE);
  const b = a + Math.round(voiced * CLIP_RATE);
  for (let i = a; i < b; i++) x[i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / CLIP_RATE);
  return x;
}

describe("clip recorder", () => {
  it("joins blocks in order and keeps its own copy of each block", () => {
    const r = new ClipRecorder();
    const one = new Float32Array([1, 2]);
    r.push(one);
    r.push(new Float32Array([3]));
    one[0] = 9; // the original buffer is handed to the ASR worker and may change
    expect(Array.from(r.take())).toEqual([1, 2, 3]);
    expect(r.take().length).toBe(0);
  });
});

describe("trimSilence", () => {
  it("cuts the quiet start and end and keeps the padding around the voice", () => {
    const out = trimSilence(signal(2, 1, 3), CLIP_RATE, 200);
    const seconds = out.length / CLIP_RATE;
    expect(seconds).toBeGreaterThan(1.3);
    expect(seconds).toBeLessThan(1.5);
  });

  it("returns an empty clip for silence", () => {
    expect(trimSilence(new Float32Array(CLIP_RATE)).length).toBe(0);
  });
});
