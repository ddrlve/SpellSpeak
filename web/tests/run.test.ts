import { describe, expect, it } from "vitest";
import { CHAPTERS, type Scroll } from "../src/game/content";
import { damageFor, FULL_HIT, GHOUL_HP, RUN_ORDER, runScrolls, scoreTurn, shardsBlocked, summarize, type TurnResult } from "../src/game/run";
import { SHARDS, SPELLS } from "../src/game/spells";
import { finalAlignment, normalizeWords } from "../src/reading/align";

/** Plays a whole run with one transcript rule, the way the run screen chains turns. */
function playRun(scrolls: Scroll[], say: (s: Scroll) => string): TurnResult[] {
  let hp = GHOUL_HP;
  return scrolls.map((scroll) => {
    const heard = say(scroll);
    const alignment = finalAlignment(normalizeWords(scroll.text), heard);
    const score = scoreTurn(scroll, alignment, hp);
    hp = score.hpAfter === 0 ? GHOUL_HP : score.hpAfter;
    return { scroll, alignment, heard, ...score, lags: [100, 200], audioSeconds: 2, computeMs: 400, reason: "complete" as const };
  });
}

describe("run order", () => {
  it("uses every spell of the book exactly once", () => {
    expect([...RUN_ORDER].sort()).toEqual(SPELLS.map((s) => s.id).sort());
  });

  it("starts and ends with an attack and never puts two defense spells in a row", () => {
    const kinds = runScrolls(CHAPTERS[0]).map((s) => s.spell.kind);
    expect(kinds[0]).toBe("attack");
    expect(kinds.at(-1)).toBe("attack");
    for (let i = 1; i < kinds.length; i++) expect(kinds[i] === "defense" && kinds[i - 1] === "defense", `turn ${i + 1}`).toBe(false);
  });

  it("gives every level its own scrolls in the run order", () => {
    for (const ch of CHAPTERS) {
      const run = runScrolls(ch);
      expect(run.map((s) => s.spell.id)).toEqual(RUN_ORDER);
      expect(run.every((s) => ch.scrolls.includes(s))).toBe(true);
    }
  });
});

describe("damage and shield rules", () => {
  it("does nothing below the fizzle line and full damage for a clear reading", () => {
    expect(damageFor(0)).toBe(0);
    expect(damageFor(0.2)).toBe(0);
    expect(damageFor(0.25)).toBe(Math.round(FULL_HIT * 0.25));
    expect(damageFor(1)).toBe(FULL_HIT);
  });

  it("blocks shards like the shield animation does", () => {
    expect(shardsBlocked(0.2)).toBe(0);
    expect(shardsBlocked(1)).toBe(SHARDS);
    expect(shardsBlocked(0.6)).toBe(3);
  });

  it("never lets a defense spell hurt the ghoul", () => {
    const wall = CHAPTERS[0].scrolls.find((s) => s.spell.id === "stones_wall")!;
    const a = finalAlignment(normalizeWords(wall.text), wall.text);
    const r = scoreTurn(wall, a, 60);
    expect(r).toMatchObject({ damage: 0, hpAfter: 60, blocked: SHARDS, stars: 3 });
  });
});

describe("a whole run", () => {
  const scrolls = runScrolls(CHAPTERS[0]);

  it("banishes a ghoul with every clear attack, the last one on the final spell", () => {
    const turns = playRun(scrolls, (s) => s.text);
    const attacks = scrolls.filter((s) => s.spell.kind === "attack").length;
    const sum = summarize(turns);
    expect(sum.banished).toBe(attacks);
    expect(turns.at(-1)!.hpAfter).toBe(0);
    expect(sum).toMatchObject({ stars: 3, wer: 0, correct: sum.total, blocked: sum.shards, weak: [] });
    expect(sum.shards).toBe(4 * SHARDS);
  });

  it("sums words over all turns and lists unclear words, most missed first", () => {
    // Every spell is read with its first word missing; "wind" and "roots" each start two spells of level 1.
    const turns = playRun(scrolls, (s) => normalizeWords(s.text).slice(1).join(" "));
    const sum = summarize(turns);
    const total = scrolls.reduce((a, s) => a + normalizeWords(s.text).length, 0);
    expect(sum.total).toBe(total);
    expect(sum.correct).toBe(total - scrolls.length);
    expect(sum.deletions).toBe(scrolls.length);
    expect(sum.wer).toBeCloseTo(scrolls.length / total);
    expect(sum.weak.length).toBeGreaterThan(0);
    for (let i = 1; i < sum.weak.length; i++) expect(sum.weak[i - 1].misses).toBeGreaterThanOrEqual(sum.weak[i].misses);
    expect(sum.weak.reduce((a, w) => a + w.misses, 0)).toBe(scrolls.length);
    expect(sum.reasons).toEqual({ complete: scrolls.length });
    expect(sum.rtf).toBeCloseTo(0.2);
    expect(sum.lagMedianMs).toBe(200);
  });

  it("does not banish anything when every spell fizzles", () => {
    const turns = playRun(scrolls, () => "hello");
    const sum = summarize(turns);
    expect(sum).toMatchObject({ banished: 0, blocked: 0, stars: 0 });
    expect(turns.every((t) => t.hpAfter === GHOUL_HP)).toBe(true);
  });
});

describe("only a 3-star reading wins", () => {
  it("keeps the ghoul alive below 3 stars, even after repeated hits", () => {
    const attack = CHAPTERS[0].scrolls.find((s) => s.spell.kind === "attack")!;
    const words = normalizeWords(attack.text);
    const a = finalAlignment(words, words.slice(1).join(" "));
    const first = scoreTurn(attack, a, GHOUL_HP);
    expect(first.stars).toBeLessThan(3);
    expect(first.hpAfter).toBeGreaterThan(0);
    expect(scoreTurn(attack, a, first.hpAfter).hpAfter).toBeGreaterThan(0);
  });

  it("lets at least one shard through unless the reading is fully clear", () => {
    expect(shardsBlocked(0.95)).toBe(SHARDS - 1);
    expect(shardsBlocked(1)).toBe(SHARDS);
  });
});
