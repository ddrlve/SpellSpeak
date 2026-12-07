/**
 * A level run: all 14 spells of a level, read one after another without a
 * button between them, against a line of ghouls with HP. Everything here is a
 * game design rule, not a measurement; the measurements (transcript, WER, lag,
 * RTF) are only collected and summed.
 */
import { percentile, type EndReason } from "./listen";
import type { Chapter, Scroll } from "./content";
import { FIZZLE, SHARDS, type SpellId } from "./spells";
import { starsFor } from "./progress";
import type { FinalAlignment, WordResult } from "../reading/align";

/**
 * Spell order inside a run. The ghoul strikes back every third turn, so a
 * defense spell comes up there; the storm closes the run. The spell book keeps
 * its own order (spells.ts).
 */
export const RUN_ORDER: SpellId[] = [
  "fire_burn",
  "three_flames",
  "stones_wall",
  "golden_sun",
  "thunder_strike",
  "wind_gust",
  "crown_break",
  "stones_crush",
  "roots_lift",
  "roots_bind",
  "whirlpool",
  "flames_dome",
  "throw_back",
  "world_of_thunder",
];

export const GHOUL_HP = 75;
/** Damage of an attack spell read fully clear. With GHOUL_HP 75, any attack read at least 75% clear (2 stars) banishes a ghoul in one hit. */
export const FULL_HIT = 100;

export function runScrolls(chapter: Chapter): Scroll[] {
  return RUN_ORDER.map((id) => {
    const s = chapter.scrolls.find((x) => x.spell.id === id);
    if (!s) throw new Error(`Spell ${id} is missing from ${chapter.id}`);
    return s;
  });
}

/** HP an attack takes, from the share of words read clearly. A fizzled spell does nothing. */
export function damageFor(power: number): number {
  return power < FIZZLE ? 0 : Math.round(FULL_HIT * power);
}

/** Shards a defense spell stops; the same rule the shield animation uses. */
export function shardsBlocked(power: number): number {
  return power < FIZZLE ? 0 : Math.round(power * SHARDS);
}

/** One spell read inside a run. */
export interface TurnResult {
  scroll: Scroll;
  alignment: FinalAlignment;
  heard: string;
  correct: number;
  total: number;
  stars: number;
  /** Share of words read clearly, 0 to 1: the strength of the spell. */
  power: number;
  /** Attack: HP taken from the ghoul. Defense: 0. */
  damage: number;
  /** Defense: shards stopped. Attack: 0. */
  blocked: number;
  /** Ghoul HP after this turn; 0 means it was banished by this turn. */
  hpAfter: number;
  lags: number[];
  audioSeconds: number;
  computeMs: number;
  reason: EndReason;
}

/** Scores one finished reading. `hp` is the ghoul's HP before the spell. */
export function scoreTurn(scroll: Scroll, alignment: FinalAlignment, hp: number): Pick<TurnResult, "correct" | "total" | "stars" | "power" | "damage" | "blocked" | "hpAfter"> {
  const total = alignment.words.length;
  const correct = alignment.words.filter((w) => w.status === "correct").length;
  const power = total === 0 ? 0 : correct / total;
  const attack = scroll.spell.kind === "attack";
  const damage = attack ? damageFor(power) : 0;
  return {
    correct,
    total,
    stars: starsFor(correct, total),
    power,
    damage,
    blocked: attack ? 0 : shardsBlocked(power),
    hpAfter: Math.max(0, hp - damage),
  };
}

export interface WeakWord {
  word: string;
  /** Where it was read least clearly first, for the practice card and the note. */
  scroll: Scroll;
  result: WordResult;
  /** Position in the scroll text, to show the word as written there. */
  index: number;
  misses: number;
}

export interface RunSummary {
  stars: number;
  correct: number;
  total: number;
  /** Over all words of the run: (S + D + I) / N. */
  wer: number;
  substitutions: number;
  deletions: number;
  insertions: number;
  banished: number;
  blocked: number;
  /** Shards thrown in all defense turns. */
  shards: number;
  lagMedianMs: number | null;
  lagP95Ms: number | null;
  /** Worker compute time over audio length, for the whole run. */
  rtf: number | null;
  reasons: Partial<Record<EndReason, number>>;
  /** Words not read clearly, most missed first. */
  weak: WeakWord[];
}

export function summarize(turns: TurnResult[]): RunSummary {
  const sum = (f: (t: TurnResult) => number) => turns.reduce((a, t) => a + f(t), 0);
  const correct = sum((t) => t.correct);
  const total = sum((t) => t.total);
  const substitutions = sum((t) => t.alignment.substitutions);
  const deletions = sum((t) => t.alignment.deletions);
  const insertions = sum((t) => t.alignment.insertions);
  const lags = turns.flatMap((t) => t.lags);
  const audio = sum((t) => t.audioSeconds);
  const defenses = turns.filter((t) => t.scroll.spell.kind === "defense").length;

  const reasons: Partial<Record<EndReason, number>> = {};
  for (const t of turns) reasons[t.reason] = (reasons[t.reason] ?? 0) + 1;

  const weak = new Map<string, WeakWord>();
  for (const t of turns)
    t.alignment.words.forEach((w, index) => {
      if (w.status === "correct") return;
      const known = weak.get(w.word);
      if (known) known.misses++;
      else weak.set(w.word, { word: w.word, scroll: t.scroll, result: w, index, misses: 1 });
    });

  return {
    stars: starsFor(correct, total),
    correct,
    total,
    wer: total === 0 ? 0 : (substitutions + deletions + insertions) / total,
    substitutions,
    deletions,
    insertions,
    banished: turns.filter((t) => t.damage > 0 && t.hpAfter === 0).length,
    blocked: sum((t) => t.blocked),
    shards: defenses * SHARDS,
    lagMedianMs: percentile(lags, 50),
    lagP95Ms: percentile(lags, 95),
    rtf: audio > 0 ? sum((t) => t.computeMs) / 1000 / audio : null,
    reasons,
    weak: [...weak.values()].sort((a, b) => b.misses - a.misses),
  };
}
