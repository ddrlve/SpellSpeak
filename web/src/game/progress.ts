/**
 * Player progress and the attempt log, kept in this browser only (localStorage).
 * The log is what testers can download and send for the report; every value in
 * it was measured during that attempt.
 */
import { CHAPTERS } from "./content";

const KEY = "spellspeak.v1";

export interface Attempt {
  at: string;
  kind: "scroll" | "word";
  id: string;
  reference: string;
  heard: string;
  wer: number;
  substitutions: number;
  deletions: number;
  insertions: number;
  correctWords: number;
  totalWords: number;
  /** Per update lag samples summary, in ms (see docs in web/README.md). */
  lagMedianMs: number | null;
  lagP95Ms: number | null;
  audioSeconds: number;
  computeMs: number;
  threads: number;
  /** True for a Tantangan Kilat attempt (time limited). */
  challenge?: boolean;
  /** True for a reading inside a level run (no button between spells). */
  run?: boolean;
}

/** Best results of the full runs of one level. */
export interface RunRecord {
  stars: number;
  banished: number;
  plays: number;
}

interface Saved {
  stars: Record<string, number>;
  days: string[];
  participant: string;
  attempts: Attempt[];
  muted: boolean;
  bolts: string[];
  /** Per chapter id; present once the level was played to the end. */
  runs: Record<string, RunRecord>;
}

/** Game design rule, not a measurement: stars from the share of words read clearly. */
export function starsFor(correct: number, total: number): number {
  const r = total === 0 ? 0 : correct / total;
  if (r === 1) return 3;
  if (r >= 0.75) return 2;
  if (r >= 0.4) return 1;
  return 0;
}

function load(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Saved> | null;
    return {
      stars: raw?.stars ?? {},
      days: raw?.days ?? [],
      participant: raw?.participant ?? "",
      attempts: raw?.attempts ?? [],
      muted: raw?.muted ?? false,
      bolts: raw?.bolts ?? [],
      runs: raw?.runs ?? {},
    };
  } catch {
    return { stars: {}, days: [], participant: "", attempts: [], muted: false, bolts: [], runs: {} };
  }
}

const state = load();
const save = () => localStorage.setItem(KEY, JSON.stringify(state));
const today = () => new Date().toLocaleDateString("en-CA");

export const progress = {
  stars: (id: string) => state.stars[id] ?? 0,

  chapterStars(chapterId: string): { got: number; max: number } {
    const ch = CHAPTERS.find((c) => c.id === chapterId)!;
    return { got: ch.scrolls.reduce((a, s) => a + (state.stars[s.id] ?? 0), 0), max: ch.scrolls.length * 3 };
  },

  /** Every spell of the level has at least one star. */
  chapterComplete(chapterIndex: number): boolean {
    return CHAPTERS[chapterIndex].scrolls.every((s) => (state.stars[s.id] ?? 0) > 0);
  },

  isUnlocked(chapterIndex: number): boolean {
    return chapterIndex === 0 || progress.chapterComplete(chapterIndex - 1);
  },

  /** The level was played to the end at least once. */
  runDone: (chapterId: string) => chapterId in state.runs,
  bestRun: (chapterId: string): RunRecord | null => state.runs[chapterId] ?? null,

  /**
   * A spell can be picked on its own (to perfect it) once its level was played
   * to the end and the spell has at least one star.
   */
  canPractice: (chapterId: string, scrollId: string) => chapterId in state.runs && (state.stars[scrollId] ?? 0) > 0,

  /** A run reached its last spell: keep the best stars per spell and the best run. */
  finishRun(chapterId: string, spellStars: [scrollId: string, stars: number][], run: { stars: number; banished: number }): void {
    for (const [id, n] of spellStars) state.stars[id] = Math.max(state.stars[id] ?? 0, n);
    const best = state.runs[chapterId];
    state.runs[chapterId] = {
      stars: Math.max(best?.stars ?? 0, run.stars),
      banished: Math.max(best?.banished ?? 0, run.banished),
      plays: (best?.plays ?? 0) + 1,
    };
    save();
  },

  /** Days in a row with at least one reading, ending today or yesterday. */
  streak(): number {
    const set = new Set(state.days);
    const d = new Date();
    if (!set.has(today())) d.setDate(d.getDate() - 1);
    let n = 0;
    while (set.has(d.toLocaleDateString("en-CA"))) {
      n++;
      d.setDate(d.getDate() - 1);
    }
    return n;
  },

  record(a: Attempt, stars: number | null): void {
    state.attempts.push(a);
    if (stars !== null) state.stars[a.id] = Math.max(state.stars[a.id] ?? 0, stars);
    if (!state.days.includes(today())) state.days.push(today());
    save();
  },

  get participant() {
    return state.participant;
  },
  set participant(v: string) {
    state.participant = v.trim().slice(0, 12);
    save();
  },

  get muted() {
    return state.muted;
  },
  set muted(v: boolean) {
    state.muted = v;
    save();
  },

  attemptCount: () => state.attempts.length,

  /** Tantangan Kilat won on this scroll. */
  hasBolt: (id: string) => state.bolts.includes(id),
  addBolt(id: string): void {
    if (!state.bolts.includes(id)) state.bolts.push(id);
    save();
  },

  exportJson(meta: Record<string, unknown>): string {
    return JSON.stringify(
      { app: "spellspeak-web", exported: new Date().toISOString(), participant: state.participant, ...meta, attempts: state.attempts },
      null,
      2,
    );
  },
};
