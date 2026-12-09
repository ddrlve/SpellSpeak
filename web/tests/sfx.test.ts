import { beforeAll, beforeEach, describe, expect, it } from "vitest";

// progress.ts reads localStorage when it loads: give it an empty store first.
const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
};

/** Counts the sound sources a call starts. No audio is produced. */
let started = 0;
const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
const node = () => ({ connect: (n: unknown) => n, gain: param(), frequency: param(), Q: param(), threshold: param(), knee: param(), ratio: param() });
class FakeAudioContext {
  currentTime = 0;
  sampleRate = 8000;
  destination = node();
  resume() {
    return Promise.resolve();
  }
  createGain() {
    return node();
  }
  createDynamicsCompressor() {
    return node();
  }
  createBiquadFilter() {
    return node();
  }
  createBuffer(_c: number, n: number) {
    return { getChannelData: () => new Float32Array(n) };
  }
  createOscillator() {
    return { ...node(), type: "sine", start: () => void started++, stop() {} };
  }
  createBufferSource() {
    return { ...node(), buffer: null, loop: false, start: () => void started++, stop() {} };
  }
}
(globalThis as { AudioContext?: unknown }).AudioContext = FakeAudioContext;

let sfx: typeof import("../src/game/sfx").sfx;
let progress: typeof import("../src/game/progress").progress;
beforeAll(async () => {
  ({ sfx } = await import("../src/game/sfx"));
  ({ progress } = await import("../src/game/progress"));
});
beforeEach(() => {
  started = 0;
  sfx.micOpen(false);
  progress.muted = false;
});

describe("sound effects and the open mic", () => {
  it("plays effects while the mic is closed", () => {
    sfx.spell("fire_burn", "fire", 1);
    sfx.hurt();
    sfx.flip();
    expect(started).toBeGreaterThan(0);
  });

  it("plays nothing but the word chime while the mic is open", () => {
    sfx.micOpen(true);
    sfx.spell("thunder_strike", "thunder", 1);
    sfx.hit(3);
    sfx.banish();
    sfx.tap();
    sfx.pop(true);
    expect(started).toBe(0);
    sfx.word(0);
    expect(started).toBeGreaterThan(0);
  });

  it("is silent again after muting, and plays again once the mic closes", () => {
    progress.muted = true;
    sfx.shield();
    expect(started).toBe(0);
    progress.muted = false;
    sfx.micOpen(true);
    sfx.micOpen(false);
    sfx.shield();
    expect(started).toBeGreaterThan(0);
  });

  it("makes a weak spell sputter instead of playing the full effect", () => {
    sfx.spell("fire_burn", "fire", 0.1);
    const fizzle = started;
    started = 0;
    sfx.spell("fire_burn", "fire", 1);
    expect(fizzle).toBeLessThan(started);
  });
});
