/**
 * Runs the browser ASR code (src/asr) in Node on the same WAV files as the
 * Python reference (tools/fixtures/reference.json) and reports any transcript
 * that differs. Exit code 1 on a mismatch. Usage: npm run check:asr
 */
import { readFileSync } from "node:fs";
import * as ort from "onnxruntime-web";
import { Zipformer } from "../src/asr/zipformer";
import { readWav } from "../src/asr/wav";

const root = new URL("../../", import.meta.url);
const dir = new URL("models/sherpa-onnx-streaming-zipformer-en-2023-06-26/", root);
const ref = JSON.parse(readFileSync(new URL("fixtures/reference.json", import.meta.url), "utf8"));
const bytes = (name: string) => new Uint8Array(readFileSync(new URL(name, dir)));

ort.env.wasm.numThreads = 1;
const model = await Zipformer.create(ort, {
  encoder: bytes("encoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx"),
  decoder: bytes("decoder-epoch-99-avg-1-chunk-16-left-128.onnx"),
  joiner: bytes("joiner-epoch-99-avg-1-chunk-16-left-128.int8.onnx"),
  tokens: readFileSync(new URL("tokens.txt", dir), "utf8"),
});

let bad = 0;
for (const f of ref.files as { path: string; text: string }[]) {
  const raw = readFileSync(new URL(f.path, root));
  const wav = readWav(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
  const s = model.createStream();
  const t0 = performance.now();
  for (let i = 0; i < wav.samples.length; i += 512) await s.accept(wav.samples.subarray(i, i + 512));
  const got = (await s.finish()).text;
  const ms = performance.now() - t0;
  const ok = got === f.text;
  if (!ok) bad++;
  console.log(`${ok ? "same" : "DIFF"}  ${f.path}  (${(wav.samples.length / 16000).toFixed(2)} s audio, ${ms.toFixed(0)} ms)`);
  if (!ok) console.log(`  python: ${f.text}\n  web:    ${got}`);
}
console.log(bad === 0 ? "All transcripts match the Python pipeline." : `${bad} transcript(s) differ.`);
process.exit(bad === 0 ? 0 : 1);
