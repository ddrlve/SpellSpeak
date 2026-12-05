import { describe, expect, it } from "vitest";
import { CHAPTERS, parseSay } from "../src/game/content";
import { LEVELS, SPELLS } from "../src/game/spells";
import { normalizeWords } from "../src/reading/align";

describe("content", () => {
  it("has exactly one word per space separated token, so spans map to words", () => {
    for (const ch of CHAPTERS)
      for (const s of ch.scrolls) expect(normalizeWords(s.text).length, s.text).toBe(s.text.split(" ").length);
  });

  it("only drills words that appear in their scroll", () => {
    for (const ch of CHAPTERS)
      for (const s of ch.scrolls) for (const w of s.words) expect(normalizeWords(s.text), `${w.word} in ${s.id}`).toContain(w.word);
  });

  it("parses respellings into focus parts", () => {
    expect(parseSay("[th]ingk")).toEqual([
      { text: "th", focus: true },
      { text: "ingk", focus: false },
    ]);
    expect(parseSay("[v]el[v]et").filter((x) => x.focus)).toHaveLength(2);
  });

  it("has every spell at every level, with the same effect and a longer line at the top level", () => {
    expect(CHAPTERS).toHaveLength(LEVELS);
    for (const ch of CHAPTERS) expect(ch.scrolls.map((s) => s.spell.id)).toEqual(SPELLS.map((s) => s.id));
    for (const sp of SPELLS) {
      const n = sp.lines.map((l) => normalizeWords(l).length);
      for (let i = 1; i < n.length; i++) expect(n[i], `${sp.id} level ${i + 1}`).toBeGreaterThanOrEqual(n[i - 1]);
      expect(n[3], sp.id).toBeGreaterThan(n[0]);
    }
  });

  it("uses unique scroll ids", () => {
    const ids = CHAPTERS.flatMap((c) => c.scrolls.map((s) => s.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});
