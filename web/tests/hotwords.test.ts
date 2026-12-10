import { describe, expect, it } from "vitest";
import { ContextGraph } from "../src/asr/hotwords";

describe("ContextGraph", () => {
  const g = new ContextGraph(["fire", "frozen beast"], 1);

  it("keeps the bonus of a finished hotword", () => {
    const a = g.forward(g.root, " fi");
    expect(a.bonus).toBe(3);
    const b = g.forward(a.state, "re");
    expect(b.bonus).toBe(2);
    expect(b.state.node).toBe(0);
    expect(g.finalize(b.state)).toBe(-0);
  });

  it("takes the bonus back when a match breaks", () => {
    const a = g.forward(g.root, " fro");
    expect(a.bonus).toBe(4);
    const b = g.forward(a.state, "g");
    expect(a.bonus + b.bonus).toBe(0);
  });

  it("takes back an unfinished match at the end", () => {
    const a = g.forward(g.root, " froz");
    expect(a.bonus + g.finalize(a.state)).toBe(0);
  });

  it("works for any split into pieces", () => {
    let s = g.root;
    let total = 0;
    for (const p of [" f", "ro", "zen", " be", "a", "st"]) {
      const r = g.forward(s, p);
      total += r.bonus;
      s = r.state;
    }
    expect(total).toBe(" frozen beast".length);
  });
});
