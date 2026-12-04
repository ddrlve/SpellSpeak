import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OnlineFbank } from "../src/asr/fbank";
import { readWav } from "../src/asr/wav";

const ref = JSON.parse(readFileSync(new URL("../tools/fixtures/reference.json", import.meta.url), "utf8"));
const raw = readFileSync(new URL(`../../${ref.fbank_file}`, import.meta.url));
const wav = readWav(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);

describe("OnlineFbank vs kaldi_native_fbank", () => {
  it("gives the same frame count after the input is finished", () => {
    const fb = new OnlineFbank();
    fb.acceptWaveform(wav.samples);
    fb.inputFinished();
    expect(fb.numFramesReady).toBe(ref.fbank_num_frames);
  });

  it("matches the reference values when fed in small chunks", () => {
    const fb = new OnlineFbank();
    for (let i = 0; i < wav.samples.length; i += 1000) fb.acceptWaveform(wav.samples.subarray(i, i + 1000));
    fb.inputFinished();
    let maxErr = 0;
    ref.fbank_first.forEach((row: number[], f: number) => {
      const got = fb.getFrame(f);
      row.forEach((v, b) => (maxErr = Math.max(maxErr, Math.abs(v - got[b]))));
    });
    expect(maxErr).toBeLessThan(2e-3);
  });
});
