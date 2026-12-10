/**
 * Hotword (contextual biasing) experiment on our own clips in data/own.
 * Runs the browser decoder in Node with several search settings and prints
 * word error rate per speaker and clip set, using the game's own word
 * matching (src/reading/align.ts: homophones and split compounds count).
 *
 * Also a false accept test: bias toward a WRONG target (a minimal pair such
 * as "bed" for a clip of "bad", or another spell's line for a sentence) and
 * count how often the decoder then writes the wrong target's word. Biasing
 * must not turn a misread word into a correct one.
 *
 * Usage: npx tsx tools/eval_hotwords.ts [out.json]
 * Model files: models/<MODEL_NAME>/ (python backend/download_models.py), or set MODEL_DIR.
 */
import { readFileSync, writeFileSync } from "node:fs";
import * as ort from "onnxruntime-web";
import { Zipformer, type StreamOptions } from "../src/asr/zipformer";
import { MODEL_FILES, MODEL_NAME, MODEL_SHAPE } from "../src/asr/models";
import { readWav } from "../src/asr/wav";
import { finalAlignment, normalizeWords, sameWord } from "../src/reading/align";

ort.env.wasm.numThreads = 1;
const root = new URL("../../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const dir = process.env.MODEL_DIR ?? `${root}models/${MODEL_NAME}/`;
const own = `${root}data/own/`;

/** Clips that are known bad recordings (silent). */
const SKIP = new Set(["wav/S02_that_3.wav"]);

/** Minimal pairs in the word list, for the false accept test. */
const PAIRS: Record<string, string> = {
  bad: "bed", bed: "bad", set: "sat", sat: "set", man: "men", men: "man",
  fine: "vine", vine: "fine", very: "ferry", ferry: "very", think: "thank", thank: "think",
  this: "that", that: "this", world: "word", word: "world", three: "tree", mother: "mutter",
  weather: "whether", months: "mouths", asked: "ask", helped: "help", texts: "text",
};

interface Clip {
  speaker: string;
  set: "words" | "spells";
  file: string;
  ref: string;
  /** Lines of the other levels of the same spell (sentences only). */
  others: string[];
}

function csv(path: string): string[][] {
  return readFileSync(path, "utf8")
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((l) => {
      const cells: string[] = [];
      let cur = "";
      let quoted = false;
      for (const ch of l) {
        if (ch === '"') quoted = !quoted;
        else if (ch === "," && !quoted) {
          cells.push(cur);
          cur = "";
        } else cur += ch;
      }
      cells.push(cur);
      return cells;
    });
}

const clips: Clip[] = [];
for (const r of csv(`${own}metadata.csv`)) {
  if (SKIP.has(r[3])) continue;
  clips.push({ speaker: r[0], set: "words", file: `${own}${r[3]}`, ref: r[1], others: [] });
}
const spellRows = csv(`${own}spells/metadata.csv`);
for (const r of spellRows) {
  const others = spellRows.filter((o) => o[1] !== r[1]).map((o) => o[4]);
  clips.push({ speaker: r[0], set: "spells", file: `${own}spells/${r[5]}`, ref: r[4], others: [...new Set(others)] });
}
const vocab = {
  words: [...new Set(clips.filter((c) => c.set === "words").map((c) => c.ref))],
  spells: [...new Set(clips.filter((c) => c.set === "spells").flatMap((c) => normalizeWords(c.ref)))],
};

const bytes = (n: string) => new Uint8Array(readFileSync(dir + n));
const model = await Zipformer.create(
  ort,
  { encoder: bytes(MODEL_FILES.encoder), decoder: bytes(MODEL_FILES.decoder), joiner: bytes(MODEL_FILES.joiner), tokens: readFileSync(dir + MODEL_FILES.tokens, "utf8") },
  MODEL_SHAPE,
);
const audio = new Map<string, Float32Array>();
for (const c of clips) {
  const raw = readFileSync(c.file);
  audio.set(c.file, readWav(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer).samples);
}

async function decode(x: Float32Array, opts: StreamOptions): Promise<string> {
  const s = model.createStream(opts);
  for (let i = 0; i < x.length; i += 512) await s.accept(x.subarray(i, i + 512));
  return (await s.finish()).text;
}

type Bias = "none" | "target" | "list" | "wrong";
interface Config {
  name: string;
  bias: Bias;
  beam?: number;
  score?: number;
}

function hotwords(c: Clip, bias: Bias): string[] | undefined {
  if (bias === "none") return undefined;
  if (bias === "list") return vocab[c.set];
  if (bias === "target") return normalizeWords(c.ref);
  // Wrong target: a minimal pair, or the closest other spell line.
  if (c.set === "words") return [PAIRS[c.ref] ?? vocab.words[(vocab.words.indexOf(c.ref) + 1) % vocab.words.length]];
  return normalizeWords(c.others[clips.indexOf(c) % c.others.length]);
}

const configs: Config[] = JSON.parse(process.env.CONFIGS ?? "null") ?? [
  { name: "greedy, no bias", bias: "none" },
  { name: "beam 4, no bias", bias: "none", beam: 4 },
  { name: "beam 4 + target 0.5", bias: "target", beam: 4, score: 0.5 },
  { name: "beam 4 + target 1.0", bias: "target", beam: 4, score: 1.0 },
  { name: "beam 4 + list 1.0", bias: "list", beam: 4, score: 1.0 },
  { name: "WRONG beam 4 + 0.5", bias: "wrong", beam: 4, score: 0.5 },
  { name: "WRONG beam 4 + 1.0", bias: "wrong", beam: 4, score: 1.0 },
];

const out: any[] = [];
for (const cfg of configs) {
  const groups = new Map<string, { err: number; n: number; ok: number; clips: number }>();
  const per: any[] = [];
  let wrongHits = 0;
  let wrongN = 0;
  let ms = 0;
  let sec = 0;
  for (const c of clips) {
    const x = audio.get(c.file)!;
    const t0 = performance.now();
    const hw = hotwords(c, cfg.bias);
    const hyp = await decode(x, hw || cfg.beam ? { hotwords: hw, beam: cfg.beam, hotwordScore: cfg.score } : {});
    ms += performance.now() - t0;
    sec += x.length / 16000;
    const ref = normalizeWords(c.ref);
    const a = finalAlignment(ref, hyp);
    const err = a.substitutions + a.deletions + a.insertions;
    const g = `${c.speaker} ${c.set}`;
    const s = groups.get(g) ?? { err: 0, n: 0, ok: 0, clips: 0 };
    s.err += err;
    s.n += ref.length;
    s.ok += err === 0 ? 1 : 0;
    s.clips++;
    groups.set(g, s);
    if (cfg.bias === "wrong") {
      // Words the wrong target has and the real line does not.
      const extra = hw!.filter((w) => !ref.some((r) => sameWord(r, w)));
      const heard = normalizeWords(hyp);
      wrongN += extra.length;
      wrongHits += extra.filter((w) => heard.some((h) => sameWord(w, h))).length;
    }
    per.push({ file: c.file.slice(own.length), ref: c.ref, hyp, err });
  }
  const row: any = { config: cfg, rtf: ms / 1000 / sec, groups: Object.fromEntries(groups), perClip: per };
  if (cfg.bias === "wrong") row.wrongTargetWordsHeard = { hits: wrongHits, of: wrongN };
  out.push(row);
  const cells = [...groups].map(([k, v]) => `${k} WER ${((v.err / v.n) * 100).toFixed(1)}% (${v.ok}/${v.clips} exact)`).join(" | ");
  console.log(`${cfg.name.padEnd(24)} RTF ${row.rtf.toFixed(3)} | ${cells}${row.wrongTargetWordsHeard ? ` | wrong target heard ${wrongHits}/${wrongN}` : ""}`);
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
