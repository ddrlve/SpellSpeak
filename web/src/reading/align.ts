/**
 * Word alignment between the scroll text (reference) and the ASR transcript.
 *
 * Live: the transcript is a prefix of what the player will say, so it is
 * aligned against the best matching prefix of the reference. That gives the
 * reading cursor without punishing words that are not read yet.
 * Final: a full Levenshtein alignment gives per word results and WER.
 */

export type WordStatus = "correct" | "substituted" | "missed";

export interface WordResult {
  word: string;
  status: WordStatus;
  /** What the model heard instead, for substitutions. */
  heard?: string;
}

export interface FinalAlignment {
  words: WordResult[];
  substitutions: number;
  deletions: number;
  insertions: number;
  /** (S + D + I) / N over the reference words. */
  wer: number;
  inserted: string[];
}

export function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^a-z' ]+/g, " ")
    .split(" ")
    .map((w) => w.replace(/^'+|'+$/g, ""))
    .filter(Boolean);
}

type Op = "match" | "sub" | "del" | "ins";

/**
 * Words that sound exactly the same. The ASR writes what it hears, so a clear
 * "their" often comes out as "there", and a clear "throne" as "thrown". These
 * are not pronunciation mistakes, so they count as the reference word. Only
 * true homophones go here: a pair that differs by any sound (back / bag,
 * three / tree) must stay a substitution.
 */
const HOMOPHONES: string[][] = [
  ["their", "there", "they're"],
  ["throne", "thrown"],
  ["through", "threw"],
  ["sun", "son"],
  ["great", "grate"],
  ["break", "brake"],
  ["world", "whirled"],
  ["higher", "hire"],
  ["build", "billed"],
  ["him", "hymn"],
  ["feet", "feat"],
  ["armor", "armour"],
  ["lightning", "lightening"],
  ["villain", "villein", "villian"],
];

const CANON = new Map<string, string>();
for (const group of HOMOPHONES) for (const w of group) CANON.set(w, group[0]);

/**
 * Comparison key of a word: homophones share one key, and an apostrophe the
 * ASR put in ("flame's" for "flames") is ignored, since it is not a sound.
 */
export function wordKey(w: string): string {
  const known = CANON.get(w);
  if (known) return known;
  const bare = w.replace(/'/g, "");
  return CANON.get(bare) ?? bare;
}

/** True when the heard word sounds the same as the reference word. */
export const sameWord = (ref: string, heard: string) => wordKey(ref) === wordKey(heard);

/**
 * The ASR sometimes splits one written word in two ("whirl pool", "sun light",
 * "frost bitten"). When two heard words written together give a reference
 * word, join them, so a clear compound is not counted as one wrong word plus
 * one extra word.
 */
export function joinCompounds(ref: string[], hyp: string[]): string[] {
  const keys = new Set(ref.map(wordKey));
  const out: string[] = [];
  for (let j = 0; j < hyp.length; j++) {
    const next = hyp[j + 1];
    if (next !== undefined && !keys.has(wordKey(hyp[j])) && keys.has(wordKey(hyp[j] + next))) {
      out.push(hyp[j] + next);
      j++;
    } else out.push(hyp[j]);
  }
  return out;
}

/**
 * Costs are ordered so that, in this priority, the alignment has
 * 1) the fewest word edits, 2) the most matched words, 3) substitutions
 * between words that look alike (so "thinks" pairs with "tinks", not "three").
 */
const EDIT = 1_000_000;
const MATCH = -1_000;

function charDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), prev[j] + 1, cur[j - 1] + 1);
    }
    prev = cur;
  }
  return prev[b.length] / Math.max(a.length, b.length, 1);
}

const step = (a: string, b: string) => (sameWord(a, b) ? MATCH : EDIT + Math.round(charDistance(a, b) * 999));

function table(ref: string[], hyp: string[]): number[][] {
  const d: number[][] = [];
  for (let i = 0; i <= ref.length; i++) {
    d.push(new Array(hyp.length + 1).fill(0));
    d[i][0] = i * EDIT;
  }
  for (let j = 0; j <= hyp.length; j++) d[0][j] = j * EDIT;
  for (let i = 1; i <= ref.length; i++) {
    for (let j = 1; j <= hyp.length; j++) {
      d[i][j] = Math.min(d[i - 1][j - 1] + step(ref[i - 1], hyp[j - 1]), d[i - 1][j] + EDIT, d[i][j - 1] + EDIT);
    }
  }
  return d;
}

/** Backtrack from (i, j) along cells that produced the minimum. */
function backtrack(d: number[][], ref: string[], hyp: string[], i: number, j: number) {
  const ops: { op: Op; r?: number; h?: number }[] = [];
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + step(ref[i - 1], hyp[j - 1])) {
      ops.push({ op: sameWord(ref[i - 1], hyp[j - 1]) ? "match" : "sub", r: i - 1, h: j - 1 });
      i--;
      j--;
    } else if (i > 0 && d[i][j] === d[i - 1][j] + EDIT) {
      ops.push({ op: "del", r: i - 1 });
      i--;
    } else {
      ops.push({ op: "ins", h: j - 1 });
      j--;
    }
  }
  return ops.reverse();
}

export interface LiveProgress {
  /** Number of reference words the reader has reached. */
  cursor: number;
  /** Reference indexes that were heard exactly. */
  matched: Set<number>;
}

export function liveProgress(ref: string[], hypText: string): LiveProgress {
  const hyp = joinCompounds(ref, normalizeWords(hypText));
  if (hyp.length === 0) return { cursor: 0, matched: new Set() };
  const d = table(ref, hyp);
  let best = 0;
  for (let i = 1; i <= ref.length; i++) if (d[i][hyp.length] <= d[best][hyp.length]) best = i;
  const matched = new Set<number>();
  let cursor = 0;
  for (const s of backtrack(d, ref, hyp, best, hyp.length)) {
    if (s.r !== undefined) cursor = s.r + 1;
    if (s.op === "match" && s.r !== undefined) matched.add(s.r);
  }
  return { cursor, matched };
}

export function finalAlignment(ref: string[], hypText: string): FinalAlignment {
  const hyp = joinCompounds(ref, normalizeWords(hypText));
  const d = table(ref, hyp);
  const words: WordResult[] = ref.map((word) => ({ word, status: "missed" }));
  const inserted: string[] = [];
  let substitutions = 0;
  let deletions = 0;
  for (const s of backtrack(d, ref, hyp, ref.length, hyp.length)) {
    if (s.op === "match") words[s.r!].status = "correct";
    else if (s.op === "sub") {
      words[s.r!] = { word: ref[s.r!], status: "substituted", heard: hyp[s.h!] };
      substitutions++;
    } else if (s.op === "del") deletions++;
    else inserted.push(hyp[s.h!]);
  }
  const wer = ref.length === 0 ? 0 : (substitutions + deletions + inserted.length) / ref.length;
  return { words, substitutions, deletions, insertions: inserted.length, wer, inserted };
}
