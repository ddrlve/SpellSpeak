/**
 * Where the browser gets the model files. Only weights are downloaded; all
 * inference runs on the player's device. Files are kept in the Cache API, so
 * the second visit (and an offline demo) does not download again.
 */
const REPO = "csukuangfj/sherpa-onnx-streaming-zipformer-en-2023-06-26";
/** Pinned commit, so every tester gets the exact files we evaluated. */
const REVISION = "672fbf1b30579d6585301139bb363f42a0ad4a24";
const CACHE = "spellspeak-models-v1";

export const MODEL_FILES = {
  encoder: "encoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx",
  decoder: "decoder-epoch-99-avg-1-chunk-16-left-128.onnx",
  joiner: "joiner-epoch-99-avg-1-chunk-16-left-128.int8.onnx",
  tokens: "tokens.txt",
} as const;

export function modelBase(): string {
  const override = import.meta.env.VITE_MODEL_BASE as string | undefined;
  if (override) return override.endsWith("/") ? override : `${override}/`;
  if (import.meta.env.DEV) return "/local-models/sherpa-onnx-streaming-zipformer-en-2023-06-26/";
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
