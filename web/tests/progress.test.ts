import { beforeAll, describe, expect, it } from "vitest";
import { CHAPTERS } from "../src/game/content";

// progress.ts reads localStorage when it loads: give it an empty store first.
const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
};

let progress: typeof import("../src/game/progress").progress;
let UNLOCK_STARS: number[];
beforeAll(async () => {
  ({ progress, UNLOCK_STARS } = await import("../src/game/progress"));
});

/** Finishes a run of a level with `total` stars spread over its spells (best stars are kept). */
function finishWith(chapterIndex: number, total: number) {
  const ch = CHAPTERS[chapterIndex];
  const spellStars = ch.scrolls.map((s, i) => [s.id, Math.max(0, Math.min(3, total - 3 * i))] as [string, number]);
  progress.finishRun(ch.id, spellStars, { stars: 1, banished: 1 });
}

describe("star gates", () => {
  it("needs 14, 21 and 28 stars to open levels 2, 3 and 4", () => {
    expect(UNLOCK_STARS).toEqual([14, 21, 28]);
  });

  it("keeps level 2 shut below the line and lets it be opened with a tap above it", () => {
    expect(progress.isUnlocked(0)).toBe(true);
    finishWith(0, 13);
    expect(progress.canOpen(1)).toBe(false);
    expect(progress.readyToOpen(1)).toBe(false);
    finishWith(0, 14);
    expect(progress.readyToOpen(1)).toBe(true);
    expect(progress.isUnlocked(1)).toBe(false);
    progress.open(1);
    expect(progress.isUnlocked(1)).toBe(true);
    expect(progress.readyToOpen(1)).toBe(false);
  });

  it("does not count a level as cleared before its run was finished", () => {
    expect(progress.chapterCleared(1)).toBe(false);
  });

  it("lets every spell, also at zero stars, be practised once the run is done", () => {
    const ch = CHAPTERS[0];
    const zero = ch.scrolls.find((s) => progress.stars(s.id) === 0)!;
    expect(progress.canPractice(ch.id, zero.id)).toBe(true);
    expect(progress.canPractice(CHAPTERS[2].id, CHAPTERS[2].scrolls[0].id)).toBe(false);
  });
});

describe("spell cards", () => {
  it("opens one card as soon as its spell is read in a run, before the run ends", () => {
    const ch = CHAPTERS[3];
    const [first, second] = ch.scrolls;
    expect(progress.canPractice(ch.id, first.id)).toBe(false);
    progress.markRead(first.id);
    expect(progress.canPractice(ch.id, first.id)).toBe(true);
    expect(progress.canPractice(ch.id, second.id)).toBe(false);
    expect(progress.runDone(ch.id)).toBe(false);
  });

  it("keeps an opened card in the save", () => {
    const id = CHAPTERS[3].scrolls[0].id;
    progress.markRead(id);
    const saved = JSON.parse(store.get("spellspeak.v1")!) as { read: string[] };
    expect(saved.read.filter((r) => r === id)).toHaveLength(1);
  });
});
