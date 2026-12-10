/**
 * A level run: all 14 spells of a level, read one after another without a
 * button between them, against a line of ghouls with HP. Everything here is a
 * game design rule, not a measurement; the measurements (transcript, WER, lag,
 * RTF) are only collected and summed.
 */
import { percentile, type EndReason } from "./listen";
import type { Chapter, Scroll } from "./content";
import { FIZZLE, SHARDS, shardsBlocked, type SpellId } from "./spells";
import { starsFor } from "./progress";
import type { FinalAlignment, WordResult } from "../reading/align";

export { shardsBlocked };

/**
 * Spell order inside a run: two attacks, then one defense, repeated
 * (A A D A A D A A D A A D A A, 10 attacks and 4 defenses). The ghoul only
 * strikes on the defense turns; the storm closes the run. The spell book
 * (spells.ts) lists the spells in this same order.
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

/** Ghoul HP. Divisible by 2 and 3, so the star hits below land on whole numbers. */
export const GHOUL_HP = 60;
/**
 * HP an attack takes from the ghoul, by stars. 3 stars banishes it outright,
 * 2 stars takes half of its full HP, 1 star a third, 0 stars (or a fizzle) nothing.
 */
export const HIT_BY_STARS = [0, GHOUL_HP / 3, GHOUL_HP / 2, GHOUL_HP] as const;

/** The cat witch's HP for the whole run. At 0 the run is lost. */
export const PLAYER_HP = 100;
/**
 * HP the witch loses on a defense turn at level 1, by the stars of the defense
 * reading: 0, 1, 2, 3 stars. Attack turns never hurt her: the ghoul only
 * strikes on defense turns, and the shards that get through the shield hit her.
 */
export const PLAYER_HIT_BY_STARS = [30, 20, 10, 0] as const;
/** Each level above 1 makes those hits this much harder (0.2 = 20% more per level, rounded). */
export const LEVEL_STEP = 0.2;

/** HP the witch loses for a defense reading with this many stars at this level (1 to 4). */
export function playerHitFor(stars: number, level = 1): number {
  const base = PLAYER_HIT_BY_STARS[Math.max(0, Math.min(3, stars))];
  return Math.round(base * (1 + LEVEL_STEP * (Math.max(1, level) - 1)));
}

export function runScrolls(chapter: Chapter): Scroll[] {
  return RUN_ORDER.map((id) => {
    const s = chapter.scrolls.find((x) => x.spell.id === id);
    if (!s) throw new Error(`Spell ${id} is missing from ${chapter.id}`);
    return s;
  });
}

/** HP an attack with this many stars takes. A fizzled spell (power below FIZZLE) does nothing. */
export function damageFor(stars: number, power = 1): number {
  return power < FIZZLE ? 0 : HIT_BY_STARS[Math.max(0, Math.min(3, stars))];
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
  /** HP the witch lost this turn: the shards that got through a defense spell. Always 0 on an attack. */
  playerDamage: number;
  /** Witch HP after this turn; 0 means the run is lost. */
  playerHpAfter: number;
  lags: number[];
  audioSeconds: number;
  computeMs: number;
  reason: EndReason;
}

type TurnScore = Pick<TurnResult, "correct" | "total" | "stars" | "power" | "damage" | "blocked" | "hpAfter" | "playerDamage" | "playerHpAfter">;

/**
 * Scores one finished reading. `hp` is the ghoul's HP and `playerHp` the
 * witch's HP before the spell.
 * Attack: the ghoul loses HP by stars and does not strike back.
 * Defense: the shield stops shards by power; the shards that get through hurt
 * the witch by the stars and the level (playerHitFor).
 */
export function scoreTurn(scroll: Scroll, alignment: FinalAlignment, hp: number, playerHp = PLAYER_HP, level = 1): TurnScore {
  const total = alignment.words.length;
  const correct = alignment.words.filter((w) => w.status === "correct").length;
  const power = total === 0 ? 0 : correct / total;
  const stars = starsFor(correct, total);
  const attack = scroll.spell.kind === "attack";
  const damage = attack ? damageFor(stars, power) : 0;
  const hpAfter = Math.max(0, hp - damage);
  const blocked = attack ? 0 : shardsBlocked(power);
  const playerDamage = attack ? 0 : playerHitFor(stars, level);
  return {
    correct,
    total,
    stars,
    power,
    damage,
    blocked,
    hpAfter,
    playerDamage,
    playerHpAfter: Math.max(0, playerHp - playerDamage),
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
  /** The witch's HP at the end; 0 means she fell and the run was lost. */
  playerHp: number;
  lost: boolean;
  /** Shards thrown in all defense turns that were played. */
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
    playerHp: turns.at(-1)?.playerHpAfter ?? PLAYER_HP,
    lost: (turns.at(-1)?.playerHpAfter ?? PLAYER_HP) === 0,
    shards: defenses * SHARDS,
    lagMedianMs: percentile(lags, 50),
    lagP95Ms: percentile(lags, 95),
    rtf: audio > 0 ? sum((t) => t.computeMs) / 1000 / audio : null,
    reasons,
    weak: [...weak.values()].sort((a, b) => b.misses - a.misses),
  };
}
