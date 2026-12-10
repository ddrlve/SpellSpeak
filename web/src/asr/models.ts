/**
 * Where the browser gets the model files. Only weights are downloaded; all
 * inference runs on the player's device. Files are kept in the Cache API, so
 * the second visit (and an offline demo) does not download again.
 */
/**
 * Kroko community model (zipformer2, CC-BY-SA 4.0, https://huggingface.co/Banafo/Kroko-ASR),
 * converted by sherpa-onnx. Chosen over the LibriSpeech model
 * sherpa-onnx-streaming-zipformer-en-2023-06-26 because it heard more words
 * right on our own Indonesian accented clips (data/own): 38 of 65 against 30
 * of 65, greedy search, at half the compute. Its chunks are longer (1.28 s
 * instead of 0.32 s), so live text arrives in bigger steps.
 */
export const MODEL_NAME = "sherpa-onnx-streaming-zipformer-en-kroko-2025-08-06";
const REPO = `csukuangfj/${MODEL_NAME}`;
/** Pinned commit, so every tester gets the exact files we evaluated. */
const REVISION = "572aaf4e2e0c603c3fc2a574d096e755a178faa1";
const CACHE = "spellspeak-models-v2";

export const MODEL_FILES = {
  encoder: "encoder.onnx",
  decoder: "decoder.onnx",
  joiner: "joiner.onnx",
  tokens: "tokens.txt",
} as const;

/** From the encoder's ONNX metadata (T, decode_chunk_len). */
export const MODEL_SHAPE = {
  /** Feature frames the encoder takes per call. */
  chunkFrames: 141,
  /** Feature frames the window moves per call. */
  chunkShift: 128,
  /** Silence added at the end, so the last word reaches a full chunk. */
  tailSeconds: 1.0,
} as const;

/**
 * Hotword biasing for the spell lines (src/asr/hotwords.ts): beam search with
 * a bonus per matched letter of the line's words. Measured on data/own with
 * tools/eval_hotwords.ts (Dec 2026): 0.5 lowers WER (S01 words 44.6% -> 33.8%,
 * S02 words 27.7% -> 15.4%, S02 spell lines 15.0% -> 10.7%) and only slightly
 * raises how often a clip of "bad" comes out as a biased "bed" (S02 6 -> 9 of
 * 62). 1.0 lowers WER much more (20.0% / 3.1% / 5.0%) but writes the biased
 * minimal pair three times as often (S02 6 -> 21 of 62), so wrong words pass.
 */
export const HOTWORDS = { beam: 4, score: 0.5 } as const;

export function modelBase(): string {
  const override = import.meta.env.VITE_MODEL_BASE as string | undefined;
  if (override) return override.endsWith("/") ? override : `${override}/`;
  if (import.meta.env.DEV) return `/local-models/${MODEL_NAME}/`;
  return `https://huggingface.co/${REPO}/resolve/${REVISION}/`;
}

export type Progress = (loaded: number, total: number) => void;

/** Fetch several files with one combined progress callback. */
export async function fetchAll(urls: string[], onProgress: Progress): Promise<Uint8Array[]> {
  const loaded = new Array(urls.length).fill(0);
  const totals = new Array(urls.length).fill(0);
  const report = () => onProgress(sum(loaded), sum(totals));
  return Promise.all(
    urls.map((url, i) =>
      fetchCached(url, (l, t) => {
        loaded[i] = l;
        totals[i] = t;
        report();
      }),
    ),
  );
}

async function fetchCached(url: string, onProgress: Progress): Promise<Uint8Array> {
  const cache = typeof caches === "undefined" ? null : await caches.open(CACHE).catch(() => null);
  const hit = await cache?.match(url);
  if (hit) {
    const bytes = new Uint8Array(await hit.arrayBuffer());
    onProgress(bytes.length, bytes.length);
    return bytes;
  }
  const res = await fetch(url, { mode: "cors" });
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}) for ${url}`);
  const total = Number(res.headers.get("Content-Length")) || 0;
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress(got, Math.max(total, got));
  }
  const bytes = new Uint8Array(got);
  let off = 0;
  for (const p of parts) {
    bytes.set(p, off);
    off += p.length;
  }
  await cache?.put(url, new Response(bytes.slice())).catch(() => undefined);
  return bytes;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
