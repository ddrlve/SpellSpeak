"""SpellSpeak local backend.

Real by default:
  Mic capture (sounddevice), Silero VAD endpoint, Jalur A streaming ASR (sherpa onnx
  zipformer) and Jalur B phonemes (wav2vec2 CTC in a separate process) scored by per.py.
  VAD parameters in vad_config.json are UNCALIBRATED placeholders.
Mock only with `python server.py --mock` (UI work without models).
Test only: `python server.py --replay clip.wav` plays the WAV at real time pace instead of
the mic, through the same real pipeline (end to end test without speaking). Every mock message
carries "mock": true and is never a measurement. Do not copy values from it into the report.

Protocol (JSON text frames over ws://127.0.0.1:8765)
  server -> client  {"type": "words", "words": [{"word", "tier", "target", "ipa": [...], "focus": [...]}]}
                    sent once on connect. "mock": true when espeak-ng was missing.
  client -> server  {"type": "start", "word": "think"}
  client -> server  {"type": "listen", "word": "think", "slow": true}   (example voice, espeak-ng)
  server -> client  {"type": "listened", "word": ...}                     (after the example played)
  server -> client  {"type": "ready", "word": ..., "target_ipa": [...]}
  server -> client  {"type": "level", "rms": f}               (mic meter, display only)
  server -> client  {"type": "partial", "text": "..."}         (Jalur A, display only)
  server -> client  {"type": "endpoint", "reason": "silence" | "max_length"}
  server -> client  {"type": "score", "word": ..., "per": f, "S": n, "D": n, "I": n, "N": n,
                     "window": [start, end], "outside": n, "per_full": f,
                     (per, S, D, I, errors, ops and focus_ok use the best matching span
                      heard_ipa[start:end], per.per_window; per_full uses all of heard_ipa)
                     "target_ipa": [...], "heard_ipa": [...], "errors": [...],
                     "ops": [{"op": "ok" | "sub" | "del" | "ins", "ref", "heard"}, ...],
                     "focus": [i, ...], "focus_ok": bool,   (target_ipa indexes the word trains,
                     and whether all of them were heard correctly; see targets.focus_indexes)
                     "heard_text": "...", "timing": {"utterance_s": f, "infer_s": f, "early_start": bool,
                     "endpoint_to_score_ms": f, "first_partial_ms": f | null}}
  server -> client  {"type": "error", "detail": "..."}   e.g. "timeout: no speech", "mic: ..."

Endpoint rule: audio only. Silero VAD sees mic frames, nothing else. Jalur A text never
reaches VAD, the endpoint, or the score. No speech for timeout_s sends an "error" with
detail "timeout: no speech" instead of an endpoint.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
import time
from dataclasses import dataclass, field

import numpy as np
import websockets

import per as per_mod
import speak
import targets
from endpointer import Endpointer, Event
from mic_stream import MicStream, WavStream
from vad_config import VadConfig, load_config
from vad_silero import SileroVad

HOST = "127.0.0.1"
PORT = int(os.environ.get("SPELLSPEAK_PORT", "8765"))  # tests can use another port
LEVEL_EVERY = 3  # frames between mic meter messages (about 96 ms)

WORDS = targets.load_words()
WORD_TIERS = targets.word_tiers(WORDS)
_warned_words: set[str] = set()


async def send(ws, mock: bool, **msg) -> None:
    """One sender. mock=True stamps "mock": true; real messages carry no mock field."""
    if mock:
        msg["mock"] = True
    await ws.send(json.dumps(msg, ensure_ascii=False))


@dataclass
class Context:
    """Loaded once at start and shared by every connection."""
    vad: object
    cfg: VadConfig
    asr: object | None = None        # jalur_a.StreamingAsr, None in mock mode
    phonemes: object | None = None   # jalur_b.PhonemeRecognizer, None in mock mode
    mock: bool = False
    replay: str = ""                 # test only: WAV path played instead of the mic
    bank: list[dict] = field(default_factory=list)
    bank_real: bool = True


def tier_for(word: str, cfg: VadConfig) -> int:
    if word in WORD_TIERS:
        return WORD_TIERS[word]
    if word not in _warned_words:
        _warned_words.add(word)
        print(f"[tier] '{word}' not in words.json, using default tier {cfg.default_tier}",
              file=sys.stderr, flush=True)
    return cfg.default_tier


def mock_heard(ref: list[str]) -> list[str]:
    """MOCK: pretend the learner replaced /θ/, /ð/, /v/ with /t/, /d/, /f/."""
    swap = {"θ": "t", "ð": "d", "v": "f"}
    return [swap.get(p, p) for p in ref]


@dataclass
class Listened:
    audio: np.ndarray
    text: str
    first_partial_ms: float | None
    t_endpoint: float
    early: asyncio.Task | None = None  # Jalur B started on the same speech before the endpoint


SPECULATE_AFTER = 5  # silent frames (about 160 ms) before Jalur B starts early


class Speculation:
    """Starts Jalur B as soon as the player goes quiet, so the score is ready about when
    the endpoint fires. Audio only: it watches the endpointer, never the transcript.
    If speech comes back, the early result is dropped and the endpoint audio is used."""

    def __init__(self, phonemes) -> None:
        self._phonemes = phonemes
        self.task: asyncio.Task | None = None

    def update(self, ep: Endpointer) -> None:
        if self._phonemes is None or not ep.speaking:
            return
        if ep.silence_frames == 0 and self.task is not None:
            self.task = None  # speech resumed: stale, ignore its result
        elif ep.silence_frames == SPECULATE_AFTER and self.task is None:
            self.task = asyncio.create_task(self._phonemes.recognize(ep.utterance_audio))


async def listen(ws, ctx: Context, tier: int, word: str) -> Listened | None:
    """Stream mic frames into the endpointer and Jalur A at the same time.
    Returns the utterance on endpoint, or None after sending an error."""
    ctx.vad.reset()
    ep = Endpointer(ctx.cfg.params_for(tier), ctx.vad)
    asr = ctx.asr.session() if ctx.asr else None
    if ctx.replay:
        mic = WavStream(ctx.replay)
    else:
        mic = MicStream(asyncio.get_running_loop(), ctx.cfg.input_device)
    try:
        mic.start()
    except Exception as e:  # sounddevice raises PortAudioError for bad devices
        await send(ws, False, type="error", detail=f"mic: {e}")
        return None
    t0, first_partial, n = time.perf_counter(), None, 0
    spec = Speculation(ctx.phonemes)
    try:
        while True:
            try:
                frame = await asyncio.wait_for(mic.get(), timeout=2.0)
            except asyncio.TimeoutError:
                await send(ws, False, type="error", detail="mic: no audio frames")
                return None
            n += 1
            ev = ep.feed(frame)  # audio only, never text
            spec.update(ep)
            if n % LEVEL_EVERY == 0:
                await send(ws, False, type="level", rms=round(float(np.sqrt(np.mean(frame ** 2))), 4))
            if asr is not None:
                text = asr.feed(frame)
                if text is not None:
                    first_partial = first_partial or (time.perf_counter() - t0) * 1000
                    await send(ws, False, type="partial", text=text)
            elif ctx.mock and n % 8 == 0:
                await send(ws, True, type="partial", text=word[: min(len(word), n // 8)])
            if ev is Event.ENDPOINT:
                t_end = time.perf_counter()
                await send(ws, False, type="endpoint", reason=ep.end_reason)
                final = asr.finish() if asr is not None else ""
                if asr is not None and final:
                    await send(ws, False, type="partial", text=final)
                return Listened(ep.utterance_audio, final, first_partial, t_end,
                                spec.task if ep.end_reason == "silence" else None)
            if ev is Event.TIMEOUT:
                await send(ws, False, type="error", detail="timeout: no speech")
                return None
    finally:
        mic.stop()


async def cast(ws, ctx: Context, word: str) -> None:
    ref, from_espeak = targets.target_ipa(word)
    if not ref:
        await send(ws, False, type="error", detail=f"no phonemes for '{word}'")
        return
    await send(ws, not from_espeak, type="ready", word=word, target_ipa=ref)
    heard_utt = await listen(ws, ctx, tier_for(word, ctx.cfg), word)
    if heard_utt is None:
        return
    early = heard_utt.early is not None
    if ctx.mock:
        heard, infer_s = mock_heard(ref), 0.0
    elif early:
        heard, infer_s = await heard_utt.early  # same speech, only trailing silence differs
    else:
        heard, infer_s = await ctx.phonemes.recognize(heard_utt.audio)
    # Game score on the best matching span: repeats or a word before it are not errors.
    result = per_mod.per_window(ref, heard)
    start, end = result["window"]
    aligned = per_mod.align(ref, heard[start:end])
    ops = [{"op": o, "ref": r, "heard": h} for o, r, h in aligned]
    focus = targets.focus_indexes(targets.word_category(word, WORDS), ref)
    timing = {
        "utterance_s": round(len(heard_utt.audio) / 16000, 3),
        "infer_s": round(infer_s, 3),
        "early_start": early,
        "endpoint_to_score_ms": round((time.perf_counter() - heard_utt.t_endpoint) * 1000, 1),
        "first_partial_ms": None if heard_utt.first_partial_ms is None
        else round(heard_utt.first_partial_ms, 1),
    }
    await send(ws, ctx.mock or not from_espeak, type="score", word=word, target_ipa=ref,
               heard_ipa=heard, heard_text=heard_utt.text, ops=ops, focus=focus,
               focus_ok=targets.focus_ok(aligned, focus), per_full=per_mod.per(ref, heard)["per"],
               timing=timing, **result)


async def listen_example(ws, word: str, slow: bool) -> None:
    """Play the target word with espeak-ng. Messages are handled one at a time, so this
    never runs while the mic is listening (the example voice cannot leak into a cast)."""
    if word not in WORD_TIERS:
        await send(ws, False, type="error", detail=f"listen: '{word}' is not a game word")
        return
    try:
        await asyncio.to_thread(speak.say, word, slow)
    except Exception as e:  # espeak-ng missing or failed
        await send(ws, False, type="error", detail=f"listen: {e}")
        return
    await send(ws, False, type="listened", word=word)


async def handle(ws, ctx: Context) -> None:
    await send(ws, ctx.mock or not ctx.bank_real, type="words", words=ctx.bank)
    async for raw in ws:
        try:
            msg = json.loads(raw)
        except json.JSONDecodeError:
            await send(ws, False, type="error", detail="invalid json")
            continue
        if msg.get("type") == "listen":
            await listen_example(ws, str(msg.get("word", "")).strip().lower(), bool(msg.get("slow", True)))
            continue
        if msg.get("type") != "start":
            await send(ws, False, type="error", detail="unknown type")
            continue
        word = str(msg.get("word", "")).strip().lower()
        try:
            await cast(ws, ctx, word)
        except websockets.ConnectionClosed:
            return
        except Exception as e:  # keep the server alive, show the failure to the player
            print(f"[cast] {type(e).__name__}: {e}", file=sys.stderr, flush=True)
            await send(ws, False, type="error", detail=f"backend: {type(e).__name__}: {e}")


def build_context(mock: bool, replay: str = "", fp32: bool = False) -> Context:
    cfg = load_config()
    ctx = Context(vad=SileroVad(), cfg=cfg, mock=mock, replay=replay)
    if replay:
        print(f"[server] REPLAY test mode: every cast plays {replay} instead of the mic",
              file=sys.stderr, flush=True)
    ctx.bank, ctx.bank_real = targets.word_bank(WORDS)
    if mock:
        print("[server] MOCK mode: partial and score are fake", file=sys.stderr, flush=True)
        return ctx
    from jalur_a import StreamingAsr
    from jalur_b import PhonemeRecognizer

    t = time.perf_counter()
    ctx.asr = StreamingAsr()
    print(f"[server] Jalur A loaded in {time.perf_counter() - t:.1f} s", flush=True)
    t = time.perf_counter()
    ctx.phonemes = PhonemeRecognizer(int8=not fp32)
    ctx.phonemes.warm_up()
    print(f"[server] Jalur B ({'fp32' if fp32 else 'int8'}) loaded in {time.perf_counter() - t:.1f} s",
          flush=True)
    return ctx


async def main(mock: bool, replay: str, fp32: bool) -> None:
    ctx = build_context(mock, replay, fp32)

    async def handler(ws) -> None:
        await handle(ws, ctx)

    # origins=[None]: accept only clients that send no Origin header (the Godot client).
    # Browsers always send Origin, so a web page cannot open the mic or read transcripts.
    async with websockets.serve(handler, HOST, PORT, origins=[None]):
        mode = "MOCK" if mock else "real"
        print(f"SpellSpeak backend ({mode}) on ws://{HOST}:{PORT}", flush=True)
        await asyncio.Future()


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="SpellSpeak backend")
    ap.add_argument("--mock", action="store_true", help="fake partial and score (UI work only)")
    ap.add_argument("--replay", default="", metavar="WAV",
                    help="test only: play this 16 kHz WAV at real time pace instead of the mic")
    ap.add_argument("--fp32", action="store_true",
                    help="Jalur B without int8 quantization (slower; default is int8)")
    args = ap.parse_args()
    try:
        asyncio.run(main(args.mock, args.replay, args.fp32))
    except KeyboardInterrupt:
        sys.exit(0)
