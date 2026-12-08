import { describe, expect, it } from "vitest";
import { finalAlignment, joinCompounds, liveProgress, normalizeWords } from "../src/reading/align";

const ref = normalizeWords("The cat thinks three spells are enough.");

describe("normalizeWords", () => {
  it("lower cases, drops punctuation, keeps apostrophes inside words", () => {
    expect(normalizeWords("Don't stop, Wizard!  'Now'")).toEqual(["don't", "stop", "wizard", "now"]);
  });
});

describe("liveProgress", () => {
  it("is empty before anything is heard", () => {
    expect(liveProgress(ref, "").cursor).toBe(0);
  });

  it("follows a correct prefix without counting unread words", () => {
    const p = liveProgress(ref, "the cat thinks");
    expect(p.cursor).toBe(3);
    expect([...p.matched]).toEqual([0, 1, 2]);
  });

  it("moves past a word that was heard wrong", () => {
    const p = liveProgress(ref, "the cat tinks three");
    expect(p.cursor).toBe(4);
    expect(p.matched.has(2)).toBe(false);
    expect(p.matched.has(3)).toBe(true);
  });
});

describe("finalAlignment", () => {
  it("scores a perfect read as WER 0", () => {
    const a = finalAlignment(ref, "the cat thinks three spells are enough");
    expect(a.wer).toBe(0);
    expect(a.words.every((w) => w.status === "correct")).toBe(true);
  });

  it("reports substitutions, deletions and insertions", () => {
    const a = finalAlignment(ref, "the cat tinks spells are are enough");
    expect(a.words[2]).toEqual({ word: "thinks", status: "substituted", heard: "tinks" });
    expect(a.words[3].status).toBe("missed");
    expect(a.substitutions).toBe(1);
    expect(a.deletions).toBe(1);
    expect(a.insertions).toBe(1);
    expect(a.wer).toBeCloseTo(3 / 7);
  });
});

describe("words that sound the same", () => {
  it("counts a homophone the ASR wrote as the reference word", () => {
    const a = finalAlignment(normalizeWords("Thunder, shatter their frozen throne"), "thunder shatter there frozen thrown");
    expect(a.words.every((w) => w.status === "correct")).toBe(true);
    expect(a.wer).toBe(0);
  });

  it("ignores an apostrophe the ASR added", () => {
    const a = finalAlignment(normalizeWords("Three flames, burn him"), "three flame's burn him");
    expect(a.words.every((w) => w.status === "correct")).toBe(true);
  });

  it("joins a compound the ASR split in two", () => {
    const a = finalAlignment(normalizeWords("Furious whirlpool, drag the villain underneath"), "furious whirl pool drag the villain under neath");
    expect(a.words.every((w) => w.status === "correct")).toBe(true);
    expect(a.insertions).toBe(0);
  });

  it("still marks a real sound swap as wrong", () => {
    const a = finalAlignment(normalizeWords("Three flames, burn him"), "tree flames burn him");
    expect(a.words[0]).toMatchObject({ status: "substituted", heard: "tree" });
  });

  it("does not join two words that are both in the scroll", () => {
    expect(joinCompounds(["wind", "throw", "him", "back"], ["wind", "throw", "him", "back"])).toEqual(["wind", "throw", "him", "back"]);
  });

  it("lights homophones live too", () => {
    const ref = normalizeWords("Golden sun, thaw this valley");
    expect([...liveProgress(ref, "golden son").matched]).toEqual([0, 1]);
  });
});
