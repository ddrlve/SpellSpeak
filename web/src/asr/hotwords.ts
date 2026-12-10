/**
 * Contextual biasing ("hotwords") for the transducer search, after the
 * ContextGraph of icefall / sherpa-onnx, but built on letters instead of BPE
 * pieces. The browser has only tokens.txt, not the SentencePiece model, so we
 * cannot split a hotword into the pieces the model would use. Walking the
 * letters of each emitted piece through the graph works for any split.
 *
 * Every letter that extends a match earns `score`. When the match breaks, the
 * walk falls back (Aho-Corasick fail link) and the bonus of the lost letters
 * is taken back, so a hypothesis only keeps the bonus of hotwords it really
 * finished. A finished hotword keeps its bonus and the walk restarts.
 */

interface Node {
  next: Map<string, number>;
  fail: number;
  depth: number;
  end: boolean;
}

export interface ContextState {
  /** Node in the graph. */
  node: number;
}

export class ContextGraph {
  private readonly nodes: Node[] = [{ next: new Map(), fail: 0, depth: 0, end: false }];
  readonly score: number;

  /**
   * @param phrases Hotwords, for example the words of the line to read.
   * @param score Bonus per matched letter, in log-probability units.
   */
  constructor(phrases: string[], score: number) {
    this.score = score;
    for (const p of phrases) {
      const text = " " + p.toLowerCase().replace(/[^a-z' ]+/g, " ").trim().replace(/\s+/g, " ");
      if (text.length < 2) continue;
      let n = 0;
      for (const c of text) {
        let to = this.nodes[n].next.get(c);
        if (to === undefined) {
          to = this.nodes.length;
          this.nodes.push({ next: new Map(), fail: 0, depth: this.nodes[n].depth + 1, end: false });
          this.nodes[n].next.set(c, to);
        }
        n = to;
      }
      this.nodes[n].end = true;
    }
    // Breadth-first fail links.
    const queue: number[] = [...this.nodes[0].next.values()];
    while (queue.length) {
      const n = queue.shift()!;
      for (const [c, to] of this.nodes[n].next) {
        let f = this.nodes[n].fail;
        while (f !== 0 && !this.nodes[f].next.has(c)) f = this.nodes[f].fail;
        const g = this.nodes[f].next.get(c);
        this.nodes[to].fail = g !== undefined && g !== to ? g : 0;
        queue.push(to);
      }
    }
  }

  get root(): ContextState {
    return { node: 0 };
  }

  /**
   * Walk the text of one emitted piece ("▁" already turned into a space).
   * Returns the score change and the new state.
   */
  forward(state: ContextState, text: string): { bonus: number; state: ContextState } {
    let n = state.node;
    let bonus = 0;
    for (const c of text) {
      let m = n;
      while (m !== 0 && !this.nodes[m].next.has(c)) m = this.nodes[m].fail;
      const to = this.nodes[m].next.get(c) ?? 0;
      bonus += (this.nodes[to].depth - this.nodes[n].depth) * this.score;
      if (this.nodes[to].end) {
        // Keep the bonus of the finished hotword and start over.
        n = 0;
      } else n = to;
    }
    return { bonus, state: { node: n } };
  }

  /** Bonus to take back at the end for a match that never finished. */
  finalize(state: ContextState): number {
    return -this.nodes[state.node].depth * this.score;
  }
}
