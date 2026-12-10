/**
 * One listening turn: stream the mic into the local ASR, report partial text,
 * and decide when the turn ends. The end rule uses audio and decoder state
 * (trailing blank frames, time), plus "every word of the scroll was heard".
 */
import type { Asr, Final, Partial } from "../asr/client";
import { ClipRecorder } from "../audio/clip";
import type { MicListener } from "../audio/mic";
import { playback } from "../audio/playback";
import { sfx } from "./sfx";

export interface AudioSource {
  listen(fn: MicListener): Promise<void>;
  stop(): void;
}

export type EndReason = "complete" | "silence" | "manual" | "timeout" | "nospeech" | "error";

export interface Outcome {
  final: Final;
  reason: EndReason;
  /** Lag samples in ms, one per transcript change. */
  lags: number[];
  /** The player's voice in this turn, 16 kHz, in memory only (for "Dengar suaramu"). */
  audio: Float32Array;
  error?: string;
}

export interface ListenOptions {
  maxSeconds: number;
  /** End after this many silent encoder frames (40 ms each) once speech was heard. */
  silenceFrames: number;
  noSpeechSeconds: number;
  onPartial(p: Partial): void;
  onLevel(level: number): void;
  /** Words to bias the ASR toward (the line on screen). Leave out to decode unbiased. */
  hotwords?: string[];
  /** Milliseconds to wait before ending when the text looks finished, or null. */
  completeAfterMs?(text: string): number | null;
}

export interface Turn {
  stop(): void;
  cancel(): void;
  done: Promise<Outcome>;
}

export function listen(asr: Asr, source: AudioSource, o: ListenOptions): Turn {
  const lags: number[] = [];
  let heard = false;
  let ended = false;
  let reason: EndReason = "manual";
  let completeTimer: number | null = null;
  const t0 = performance.now();
  const clip = new ClipRecorder();
  // A recording that is still playing would go straight back into the mic.
  playback.stop();
  // While the mic is open the game plays no sound effects (only the word chime), so it never hears itself.
  sfx.micOpen(true);
  let resolveDone!: (v: Outcome) => void;
  const done = new Promise<Outcome>((r) => (resolveDone = r));

  const end = (why: EndReason) => {
    if (ended) return;
    ended = true;
    reason = why;
    source.stop();
    sfx.micOpen(false);
    window.clearInterval(clock);
    if (completeTimer !== null) window.clearTimeout(completeTimer);
    o.onLevel(0);
    asr.finish();
  };

  asr.start({
    onPartial(p) {
      if (ended) return;
      if (p.text) heard = true;
      if (Number.isFinite(p.lagMs)) lags.push(p.lagMs);
      o.onPartial(p);
      const wait = o.completeAfterMs?.(p.text) ?? null;
      if (wait !== null && completeTimer === null) completeTimer = window.setTimeout(() => end("complete"), wait);
      if (heard && p.trailingBlankFrames >= o.silenceFrames) end("silence");
    },
    onFinal(final) {
      resolveDone({ final, reason, lags, audio: clip.take() });
    },
    onError(message) {
      ended = true;
      source.stop();
      sfx.micOpen(false);
      window.clearInterval(clock);
      resolveDone({ final: { text: "", audioSeconds: 0, computeMs: 0 }, reason: "error", lags, audio: new Float32Array(0), error: message });
    },
  }, o.hotwords);

  const clock = window.setInterval(() => {
    const s = (performance.now() - t0) / 1000;
    if (s > o.maxSeconds) end("timeout");
    else if (!heard && s > o.noSpeechSeconds) end("nospeech");
  }, 200);

  void source
    .listen((samples, level, at) => {
      if (ended) return;
      o.onLevel(level);
      // Copy before the push: the ASR worker takes over the original buffer.
      clip.push(samples);
      asr.push(samples, at);
    })
    .catch((e: unknown) => {
      ended = true;
      sfx.micOpen(false);
      window.clearInterval(clock);
      asr.cancel();
      resolveDone({
        final: { text: "", audioSeconds: 0, computeMs: 0 },
        reason: "error",
        lags,
        audio: new Float32Array(0),
        error: (e as { kind?: string }).kind ?? String(e),
      });
    });

  return {
    stop: () => end("manual"),
    cancel: () => {
      ended = true;
      source.stop();
      sfx.micOpen(false);
      window.clearInterval(clock);
      asr.cancel();
    },
    done,
  };
}

export function percentile(xs: number[], p: number): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
}
