import { describe, expect, it } from "vitest";
import { CHAPTERS, parseSay } from "../src/game/content";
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
});
