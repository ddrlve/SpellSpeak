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

  createStream(): ZipformerStream {
    return new ZipformerStream(this);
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

  constructor(model: Zipformer) {
    this.model = model;
    this.states = model.zeroStates();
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
      await this.greedy(encoderOut);
    }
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
