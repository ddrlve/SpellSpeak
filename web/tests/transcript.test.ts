import { beforeAll, describe, expect, it } from "vitest";

// progress.ts reads localStorage when it loads: give it an empty store first.
const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
};

let progress: typeof import("../src/game/progress").progress;
beforeAll(async () => {
  ({ progress } = await import("../src/game/progress"));
});

describe("transcript panel choice", () => {
  it("starts hidden and is remembered", () => {
    expect(progress.showTranscript).toBe(false);
    progress.showTranscript = true;
    expect(JSON.parse(store.get("spellspeak.v1")!).transcript).toBe(true);
    expect(progress.showTranscript).toBe(true);
  });
});
