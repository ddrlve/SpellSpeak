/**
 * Jalur A in the browser: the streaming zipformer runs here, off the main
 * thread, so the game keeps 60 fps while the model decodes.
 */
import * as ort from "onnxruntime-web/wasm";
import { fetchAll, HOTWORDS, MODEL_FILES, MODEL_SHAPE } from "./models";
import type { FromWorker, ToWorker } from "./protocol";
import { Zipformer, type ZipformerStream } from "./zipformer";

const post = (m: FromWorker) => self.postMessage(m);

let model: Zipformer | null = null;
let stream: ZipformerStream | null = null;
let computeMs = 0;
let audioSamples = 0;
let pending = 0;

async function load(base: string): Promise<void> {
  const t0 = performance.now();
  ort.env.wasm.wasmPaths = new URL(`${import.meta.env.BASE_URL}ort/`, self.location.origin).href;
  const threads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
  ort.env.wasm.numThreads = threads;
  const files = [MODEL_FILES.encoder, MODEL_FILES.decoder, MODEL_FILES.joiner, MODEL_FILES.tokens];
  const [encoder, decoder, joiner, tokens] = await fetchAll(
    files.map((f) => base + f),
    (loaded, total) => post({ type: "progress", loaded, total }),
  );
  model = await Zipformer.create(ort, { encoder, decoder, joiner, tokens: new TextDecoder().decode(tokens) }, MODEL_SHAPE, {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
  });
  // Warm up once so the first real chunk is not slow (long enough for one full chunk).
  const warm = model.createStream();
  await warm.accept(new Float32Array(Math.ceil(((MODEL_SHAPE.chunkFrames + 4) / 100) * 16000)));
  post({ type: "ready", threads, loadMs: performance.now() - t0 });
}

self.onmessage = async (ev: MessageEvent<ToWorker>) => {
  const m = ev.data;
  try {
    if (m.type === "load") await load(m.base);
    else if (m.type === "start") {
      if (!model) throw new Error("Model not loaded");
      const hotwords = m.hotwords?.filter(Boolean);
      stream = model.createStream(
        hotwords?.length ? { hotwords, beam: HOTWORDS.beam, hotwordScore: HOTWORDS.score } : {},
      );
      computeMs = 0;
      audioSamples = 0;
      pending = 0;
    } else if (m.type === "audio" && stream) {
      const s = stream;
      audioSamples += m.samples.length;
      pending += m.samples.length;
      const t0 = performance.now();
      const r = await s.accept(m.samples);
      pending -= m.samples.length;
      if (s !== stream) return;
      const spent = performance.now() - t0;
      computeMs += spent;
      post({
        type: "partial",
        text: r.text,
        trailingBlankFrames: r.trailingBlankFrames,
        at: m.at,
        computeMs: spent,
        backlogMs: (pending / 16000) * 1000,
      });
    } else if (m.type === "finish" && stream) {
      const s = stream;
      stream = null;
      const t0 = performance.now();
      const r = await s.finish();
      computeMs += performance.now() - t0;
      post({ type: "final", text: r.text, audioSeconds: audioSamples / 16000, computeMs });
    }
  } catch (e) {
    post({ type: "error", message: e instanceof Error ? e.message : String(e) });
  }
};
