import { describe, expect, it } from "vitest";
import { CHAPTERS, type Scroll } from "../src/game/content";
import { damageFor, LEVEL_STEP, PLAYER_HIT_BY_STARS, playerHitFor, GHOUL_HP, HIT_BY_STARS, PLAYER_HP, RUN_ORDER, runScrolls, scoreTurn, shardsBlocked, summarize, type TurnResult } from "../src/game/run";
import { SHARDS, SPELLS } from "../src/game/spells";
import { finalAlignment, normalizeWords } from "../src/reading/align";

/** Plays a whole run with one transcript rule, the way the run screen chains turns. */
function playRun(scrolls: Scroll[], say: (s: Scroll) => string): TurnResult[] {
  let hp = GHOUL_HP;
  let playerHp = PLAYER_HP;
  const turns: TurnResult[] = [];
  for (const scroll of scrolls) {
    if (playerHp === 0) break;
    const heard = say(scroll);
    const alignment = finalAlignment(normalizeWords(scroll.text), heard);
    const score = scoreTurn(scroll, alignment, hp, playerHp);
    hp = score.hpAfter === 0 ? GHOUL_HP : score.hpAfter;
    playerHp = score.playerHpAfter;
    turns.push( { scroll, alignment, heard, ...score, lags: [100, 200], audioSeconds: 2, computeMs: 400, reason: "complete" as const });
  }
  return turns;
}

describe("run order", () => {
  it("uses every spell of the book exactly once", () => {
    expect([...RUN_ORDER].sort()).toEqual(SPELLS.map((s) => s.id).sort());
  });

  it("plays two attacks, then one defense, until all 14 spells are read", () => {
    const kinds = runScrolls(CHAPTERS[0]).map((s) => s.spell.kind);
    expect(kinds).toHaveLength(14);
    kinds.forEach((k, i) => expect(k, `turn ${i + 1}`).toBe(i % 3 === 2 ? "defense" : "attack"));
  });

  it("lists the spell book in the run order", () => {
    expect(SPELLS.map((s) => s.id)).toEqual(RUN_ORDER);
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
  it("hits by stars: 3 banishes, 2 takes half, 1 takes a third, 0 nothing", () => {
    expect(damageFor(3)).toBe(GHOUL_HP);
    expect(damageFor(2)).toBe(GHOUL_HP / 2);
    expect(damageFor(1)).toBe(GHOUL_HP / 3);
    expect(damageFor(0)).toBe(0);
    expect(damageFor(1, 0.2)).toBe(0);
    expect(HIT_BY_STARS.every((n) => Number.isInteger(n))).toBe(true);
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
    expect(r).toMatchObject({ damage: 0, hpAfter: 60, blocked: SHARDS, stars: 3, playerDamage: 0 });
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

/** Reads `scroll` with the first `miss` words left out. */
function readMissing(scroll: Scroll, miss: number) {
  const words = normalizeWords(scroll.text);
  return finalAlignment(words, words.slice(miss).join(" "));
}

describe("star hits on the ghoul", () => {
  // Level 4 lines are long enough to land on 2 and 1 stars by leaving words out.
  const attack = CHAPTERS[3].scrolls.find((s) => s.spell.id === "stones_crush")!; // 5 words

  it("banishes the ghoul at once with 3 stars, even at full HP", () => {
    const r = scoreTurn(attack, readMissing(attack, 0), GHOUL_HP);
    expect(r).toMatchObject({ stars: 3, hpAfter: 0, playerDamage: 0 });
  });

  it("takes half its full HP with 2 stars, so two 2-star hits banish it", () => {
    const a = readMissing(attack, 1); // 4 of 5
    const first = scoreTurn(attack, a, GHOUL_HP);
    expect(first).toMatchObject({ stars: 2, hpAfter: GHOUL_HP / 2 });
    expect(scoreTurn(attack, a, first.hpAfter).hpAfter).toBe(0);
  });

  it("takes a third of its full HP with 1 star, so three 1-star hits banish it", () => {
    const a = readMissing(attack, 2); // 3 of 5
    let hp = GHOUL_HP;
    for (const left of [40, 20, 0]) {
      const r = scoreTurn(attack, a, hp);
      expect(r.stars).toBe(1);
      expect(r.hpAfter).toBe(left);
      hp = r.hpAfter;
    }
  });
});

describe("the ghoul hurts the witch", () => {
  const attack = CHAPTERS[3].scrolls.find((s) => s.spell.id === "stones_crush")!;
  const wall = CHAPTERS[0].scrolls.find((s) => s.spell.id === "stones_wall")!;

  it("never strikes back after an attack, whatever the stars or level", () => {
    for (let miss = 0; miss <= 5; miss++)
      for (let level = 1; level <= 4; level++)
        expect(scoreTurn(attack, readMissing(attack, miss), GHOUL_HP, 100, level)).toMatchObject({ playerDamage: 0, playerHpAfter: 100 });
  });

  it("hurts only on defense turns in a whole run", () => {
    const turns = playRun(runScrolls(CHAPTERS[0]), () => "hello");
    for (const t of turns) if (t.scroll.spell.kind === "attack") expect(t.playerDamage).toBe(0);
    expect(turns.filter((t) => t.playerDamage > 0).every((t) => t.scroll.spell.kind === "defense")).toBe(true);
  });

  it("hurts by the stars of a defense reading, and not at all at 3 stars", () => {
    expect(PLAYER_HIT_BY_STARS).toEqual([30, 20, 10, 0]);
    const miss = scoreTurn(wall, finalAlignment(normalizeWords(wall.text), "hello"), GHOUL_HP, 100, 1);
    expect(miss).toMatchObject({ blocked: 0, playerDamage: 30, playerHpAfter: 70 });
    expect(scoreTurn(wall, finalAlignment(normalizeWords(wall.text), wall.text), GHOUL_HP, 100, 4).playerDamage).toBe(0);
  });

  it("hits harder at higher levels", () => {
    for (let stars = 0; stars < 3; stars++)
      for (let level = 2; level <= 4; level++) expect(playerHitFor(stars, level)).toBeGreaterThanOrEqual(playerHitFor(stars, level - 1));
    expect(playerHitFor(0, 4)).toBe(Math.round(30 * (1 + 3 * LEVEL_STEP)));
    expect(playerHitFor(0, 4)).toBeGreaterThan(playerHitFor(0, 1));
    expect(playerHitFor(3, 4)).toBe(0);
  });

  it("never takes the witch below 0", () => {
    expect(scoreTurn(wall, finalAlignment(normalizeWords(wall.text), "hello"), GHOUL_HP, 5).playerHpAfter).toBe(0);
  });

  it("lets at least one shard through unless the reading is fully clear", () => {
    expect(shardsBlocked(0.95)).toBe(SHARDS - 1);
    expect(shardsBlocked(1)).toBe(SHARDS);
  });
});

describe("losing a run", () => {
  it("ends the run early when the witch falls, and the summary says so", () => {
    const turns = playRun(runScrolls(CHAPTERS[0]), () => "hello");
    const sum = summarize(turns);
    expect(turns.length).toBeLessThan(RUN_ORDER.length);
    expect(sum).toMatchObject({ lost: true, playerHp: 0, banished: 0 });
  });

  it("falls on the 4th defense at level 1 when every reading misses, and survives 1-star defenses", () => {
    expect([0, 1, 2, 3].map((n) => playerHitFor(n, 4))).toEqual([48, 32, 16, 0]);
    const turns = playRun(runScrolls(CHAPTERS[0]), () => "hello");
    expect(turns.filter((t) => t.scroll.spell.kind === "defense")).toHaveLength(4);
    expect(turns.at(-1)!.scroll.spell.kind).toBe("defense");
    expect(4 * playerHitFor(1, 1)).toBeLessThan(PLAYER_HP);
  });

  it("is survived by a fully clear run with all HP left", () => {
    const sum = summarize(playRun(runScrolls(CHAPTERS[0]), (s) => s.text));
    expect(sum).toMatchObject({ lost: false, playerHp: PLAYER_HP });
  });
});
