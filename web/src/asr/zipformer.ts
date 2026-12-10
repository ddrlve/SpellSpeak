/**
 * Streaming zipformer2 transducer (sherpa-onnx export) on onnxruntime, with
 * greedy search. The model in use is set in models.ts.
 *
 * Chunking follows sherpa-onnx: the encoder takes T feature frames and the
 * window moves by decode_chunk_len frames (both from the model's metadata,
 * passed in as ModelShape). A chunk is decoded only when more than T frames
 * are ready. Every encoder state starts at zero.
 * Checked against the Python pipeline with `npm run check:asr`.
 */
import type * as Ort from "onnxruntime-web";
import { NUM_BINS, OnlineFbank, SAMPLE_RATE } from "./fbank";
import { ContextGraph, type ContextState } from "./hotwords";

const BLANK = 0;
const UNK = 2;
const CONTEXT = 2;
/** Encoder output frames are 40 ms apart (feature shift 10 ms, subsampling 4). */
export const FRAME_SECONDS = 0.04;

export interface ModelShape {
  /** T: feature frames per encoder call. */
  chunkFrames: number;
  /** decode_chunk_len: feature frames the window moves per call. */
  chunkShift: number;
  /** Silence added by finish(), so the last word reaches a full chunk. */
  tailSeconds: number;
}

/** sherpa-onnx-streaming-zipformer-en-2023-06-26, the model used before. */
export const LIBRISPEECH_SHAPE: ModelShape = { chunkFrames: 45, chunkShift: 32, tailSeconds: 0.3 };

/**
 * Search options for one stream. With no hotwords the stream uses plain greedy
 * search, exactly as before.
 */
export interface StreamOptions {
  /** Words or phrases to favour, for example the words of the line on screen. */
  hotwords?: string[];
  /** Bonus per matched letter of a hotword (log-probability units). */
  hotwordScore?: number;
  /** Hypotheses kept per frame; 1 is greedy search with the bonus. */
  beam?: number;
}

export interface ModelBytes {
  encoder: Uint8Array;
  decoder: Uint8Array;
  joiner: Uint8Array;
  tokens: string;
}

export interface AsrResult {
  text: string;
  /** Encoder frames decoded since the last emitted token (for endpointing). */
  trailingBlankFrames: number;
  /** Seconds of audio covered by decoded encoder frames. */
  decodedSeconds: number;
}

type OrtModule = typeof Ort;

export class Zipformer {
  private readonly ort: OrtModule;
  private readonly encoder: Ort.InferenceSession;
  private readonly decoder: Ort.InferenceSession;
  private readonly joiner: Ort.InferenceSession;
  private readonly pieces: string[];
  readonly shape: ModelShape;

  private constructor(
    ort: OrtModule,
    encoder: Ort.InferenceSession,
    decoder: Ort.InferenceSession,
    joiner: Ort.InferenceSession,
    pieces: string[],
    shape: ModelShape,
  ) {
    this.ort = ort;
    this.shape = shape;
    this.encoder = encoder;
    this.decoder = decoder;
    this.joiner = joiner;
    this.pieces = pieces;
  }

  static async create(ort: OrtModule, m: ModelBytes, shape: ModelShape, opts: Ort.InferenceSession.SessionOptions = {}): Promise<Zipformer> {
    const [encoder, decoder, joiner] = await Promise.all([
      ort.InferenceSession.create(m.encoder, opts),
      ort.InferenceSession.create(m.decoder, opts),
      ort.InferenceSession.create(m.joiner, opts),
    ]);
    const pieces: string[] = [];
    for (const line of m.tokens.split(/\r?\n/)) {
      const cut = line.lastIndexOf(" ");
      if (cut > 0) pieces[Number(line.slice(cut + 1))] = line.slice(0, cut);
    }
    return new Zipformer(ort, encoder, decoder, joiner, pieces, shape);
  }

  createStream(opts: StreamOptions = {}): ZipformerStream {
    return new ZipformerStream(this, opts);
  }

  /** @internal */
  zeroStates(): Record<string, Ort.Tensor> {
    const states: Record<string, Ort.Tensor> = {};
    for (const meta of this.encoder.inputMetadata) {
      if (meta.name === "x" || !meta.isTensor) continue;
      const dims = meta.shape.map((d) => (typeof d === "number" ? d : 1));
      const size = dims.reduce((a, b) => a * b, 1);
      states[meta.name] =
        meta.type === "int64"
          ? new this.ort.Tensor("int64", new BigInt64Array(size), dims)
          : new this.ort.Tensor("float32", new Float32Array(size), dims);
    }
    return states;
  }

  /** @internal */
  async runEncoder(x: Float32Array, states: Record<string, Ort.Tensor>) {
    const feeds = { ...states, x: new this.ort.Tensor("float32", x, [1, this.shape.chunkFrames, NUM_BINS]) };
    const out = await this.encoder.run(feeds);
    const next: Record<string, Ort.Tensor> = {};
    for (const name of Object.keys(states)) next[name] = out[`new_${name}`];
    return { encoderOut: out.encoder_out, states: next };
  }

  /** @internal */
  async runDecoder(context: number[]): Promise<Float32Array> {
    const y = new this.ort.Tensor("int64", BigInt64Array.from(context.map((t) => BigInt(t))), [1, CONTEXT]);
    const out = await this.decoder.run({ y });
    return out.decoder_out.data as Float32Array;
  }

  /** @internal */
  async runJoiner(enc: Float32Array, dec: Float32Array): Promise<Float32Array> {
    const out = await this.joiner.run({
      encoder_out: new this.ort.Tensor("float32", enc, [1, enc.length]),
      decoder_out: new this.ort.Tensor("float32", dec, [1, dec.length]),
    });
    return out.logit.data as Float32Array;
  }

  /** @internal Decoder output for several contexts, one row of `dim` each. */
  async runDecoderBatch(contexts: number[][]): Promise<Float32Array[]> {
    const y = new this.ort.Tensor("int64", BigInt64Array.from(contexts.flat().map((t) => BigInt(t))), [contexts.length, CONTEXT]);
    const data = (await this.decoder.run({ y })).decoder_out.data as Float32Array;
    const dim = data.length / contexts.length;
    return contexts.map((_, i) => data.slice(i * dim, (i + 1) * dim));
  }

  /** @internal Joiner for one encoder frame against several decoder outputs. */
  async runJoinerBatch(enc: Float32Array, decs: Float32Array[]): Promise<Float32Array[]> {
    const n = decs.length;
    const e = new Float32Array(n * enc.length);
    const d = new Float32Array(n * decs[0].length);
    for (let i = 0; i < n; i++) {
      e.set(enc, i * enc.length);
      d.set(decs[i], i * decs[0].length);
    }
    const out = await this.joiner.run({
      encoder_out: new this.ort.Tensor("float32", e, [n, enc.length]),
      decoder_out: new this.ort.Tensor("float32", d, [n, decs[0].length]),
    });
    const data = out.logit.data as Float32Array;
    const v = data.length / n;
    return decs.map((_, i) => data.slice(i * v, (i + 1) * v));
  }

  /** @internal Text of a piece, with the word marker as a space. */
  pieceText(id: number): string {
    return this.piece(id).replace(/▁/g, " ").toLowerCase();
  }

  /** @internal */
  piece(id: number): string {
    return this.pieces[id] ?? "";
  }
}

export class ZipformerStream {
  private readonly fbank = new OnlineFbank();
  private states: Record<string, Ort.Tensor>;
  private processed = 0;
  private readonly tokens: number[] = [];
  private context: number[] = [-1, BLANK];
  private decoderOut: Float32Array | null = null;
  private trailingBlank = 0;
  private encoderFrames = 0;
  private finished = false;
  private busy: Promise<void> = Promise.resolve();
  private readonly model: Zipformer;
  private readonly graph: ContextGraph | null;
  private readonly beam: number;
  private hyps: Hyp[] = [];
  private readonly decCache = new Map<string, Float32Array>();

  constructor(model: Zipformer, opts: StreamOptions = {}) {
    this.model = model;
    this.states = model.zeroStates();
    const words = opts.hotwords?.filter((w) => w.trim()) ?? [];
    // Beam search also runs with an empty graph when only `beam` is given.
    this.graph = words.length || opts.beam ? new ContextGraph(words, opts.hotwordScore ?? 0.5) : null;
    this.beam = opts.beam ?? 4;
    if (this.graph) this.hyps = [{ tokens: [], context: [-1, BLANK], logp: 0, bonus: 0, ctx: this.graph.root, trailing: 0 }];
  }

  /** Queue 16 kHz float samples and decode every chunk that is ready. */
  accept(samples: Float32Array): Promise<AsrResult> {
    this.fbank.acceptWaveform(samples);
    return this.schedule();
  }

  /** Flush with the model's tail of silence and decode the rest. */
  finish(): Promise<AsrResult> {
    if (!this.finished) {
      this.finished = true;
      this.fbank.acceptWaveform(new Float32Array(Math.round(this.model.shape.tailSeconds * SAMPLE_RATE)));
      this.fbank.inputFinished();
    }
    return this.schedule();
  }

  result(): AsrResult {
    if (this.graph) {
      const g = this.graph;
      const final = this.finished;
      const rank = (h: Hyp) => h.logp + h.bonus + (final ? g.finalize(h.ctx) : 0);
      const best = this.hyps.reduce((a, b) => (rank(b) > rank(a) ? b : a));
      this.tokens.length = 0;
      this.tokens.push(...best.tokens);
      this.trailingBlank = best.trailing;
    }
    const text = this.tokens
      .map((t) => this.model.piece(t))
      .join("")
      .replace(/▁/g, " ")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
    return { text, trailingBlankFrames: this.trailingBlank, decodedSeconds: this.encoderFrames * FRAME_SECONDS };
  }

  private schedule(): Promise<AsrResult> {
    this.busy = this.busy.then(() => this.decodeReady());
    return this.busy.then(() => this.result());
  }

  private async decodeReady(): Promise<void> {
    if (!this.decoderOut) this.decoderOut = await this.model.runDecoder(this.context);
    const { chunkFrames: T, chunkShift } = this.model.shape;
    while (this.processed + T < this.fbank.numFramesReady) {
      const x = new Float32Array(T * NUM_BINS);
      for (let i = 0; i < T; i++) x.set(this.fbank.getFrame(this.processed + i), i * NUM_BINS);
      const { encoderOut, states } = await this.model.runEncoder(x, this.states);
      this.states = states;
      this.processed += chunkShift;
      if (this.graph) await this.biasedSearch(encoderOut);
      else await this.greedy(encoderOut);
    }
  }

  /**
   * Modified beam search (at most one token per frame) with the hotword bonus,
   * as in sherpa-onnx. For each hypothesis the best few tokens by acoustic
   * score get the bonus added, then the best `beam` of all are kept.
   */
  private async biasedSearch(encoderOut: Ort.Tensor): Promise<void> {
    const g = this.graph!;
    const [, frames, dim] = encoderOut.dims as number[];
    const data = encoderOut.data as Float32Array;
    const perHyp = this.beam + 4;
    for (let t = 0; t < frames; t++) {
      const missing = [...new Set(this.hyps.map((h) => key(h.context)))].filter((k) => !this.decCache.has(k));
      if (missing.length) {
        const outs = await this.model.runDecoderBatch(missing.map((k) => k.split(",").map(Number)));
        missing.forEach((k, i) => this.decCache.set(k, outs[i]));
      }
      const logits = await this.model.runJoinerBatch(
        data.slice(t * dim, (t + 1) * dim),
        this.hyps.map((h) => this.decCache.get(key(h.context))!),
      );
      const next = new Map<string, Hyp>();
      const cands: Hyp[] = [];
      this.hyps.forEach((h, i) => {
        const lp = logSoftmax(logits[i]);
        cands.push({ ...h, logp: h.logp + lp[BLANK], trailing: h.trailing + 1 });
        for (const k of topK(lp, perHyp)) {
          if (k === BLANK || k === UNK) continue;
          const { bonus, state } = g.forward(h.ctx, this.model.pieceText(k));
          cands.push({
            tokens: [...h.tokens, k],
            context: [h.context[1], k],
            logp: h.logp + lp[k],
            bonus: h.bonus + bonus,
            ctx: state,
            trailing: 0,
          });
        }
      });
      cands.sort((a, b) => b.logp + b.bonus - (a.logp + a.bonus));
      for (const c of cands) {
        const k = c.tokens.join(",");
        const old = next.get(k);
        if (old) {
          old.logp = logAdd(old.logp, c.logp);
          continue;
        }
        if (next.size < this.beam) next.set(k, c);
      }
      this.hyps = [...next.values()];
      this.encoderFrames++;
    }
    if (this.decCache.size > 512) this.decCache.clear();
  }

  private async greedy(encoderOut: Ort.Tensor): Promise<void> {
    const [, frames, dim] = encoderOut.dims as number[];
    const data = encoderOut.data as Float32Array;
    for (let t = 0; t < frames; t++) {
      const logits = await this.model.runJoiner(data.slice(t * dim, (t + 1) * dim), this.decoderOut!);
      let best = 0;
      for (let k = 1; k < logits.length; k++) if (logits[k] > logits[best]) best = k;
      this.encoderFrames++;
      if (best !== BLANK && best !== UNK) {
        this.tokens.push(best);
        this.context = [...this.context.slice(1), best];
        this.decoderOut = await this.model.runDecoder(this.context);
        this.trailingBlank = 0;
      } else {
        this.trailingBlank++;
      }
    }
  }
}

interface Hyp {
  tokens: number[];
  context: number[];
  /** Acoustic log probability. */
  logp: number;
  /** Hotword bonus so far. */
  bonus: number;
  ctx: ContextState;
  trailing: number;
}

const key = (c: number[]) => c.join(",");

function logSoftmax(x: Float32Array): Float32Array {
  let m = -Infinity;
  for (const v of x) if (v > m) m = v;
  let s = 0;
  for (const v of x) s += Math.exp(v - m);
  const z = m + Math.log(s);
  return x.map((v) => v - z);
}

function topK(x: Float32Array, k: number): number[] {
  const best: number[] = [];
  for (let i = 0; i < x.length; i++) {
    if (best.length < k || x[i] > x[best[best.length - 1]]) {
      let j = best.length < k ? best.length : k - 1;
      while (j > 0 && x[best[j - 1]] < x[i]) {
        best[j] = best[j - 1];
        j--;
      }
      best[j] = i;
    }
  }
  return best;
}

function logAdd(a: number, b: number): number {
  const m = Math.max(a, b);
  return m + Math.log(Math.exp(a - m) + Math.exp(b - m));
}
