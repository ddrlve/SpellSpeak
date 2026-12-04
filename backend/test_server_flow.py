"""Server message flow tests with a fake mic, a stub VAD and stub models.
Logic only. No accuracy claims: every value below is synthetic."""
from __future__ import annotations

import asyncio
import json

import numpy as np

import server
from endpointer import FRAME_SAMPLES
from vad_config import load_config


class FakeWs:
    def __init__(self, incoming: list[dict]) -> None:
        self._incoming = [json.dumps(m) for m in incoming]
        self.sent: list[dict] = []

    def __aiter__(self):
        async def gen():
            for raw in self._incoming:
                yield raw
        return gen()

    async def send(self, raw: str) -> None:
        self.sent.append(json.loads(raw))


class StubVad:
    def reset(self) -> None:
        pass

    def __call__(self, frame: np.ndarray) -> float:
        return 1.0 if float(np.abs(frame).max()) > 0.1 else 0.0


class StubAsrSession:
    def __init__(self) -> None:
        self.n = 0

    def feed(self, frame: np.ndarray) -> str | None:
        self.n += 1
        return "tink" if self.n == 10 else None

    def finish(self) -> str:
        return "think"


class StubAsr:
    def session(self) -> StubAsrSession:
        return StubAsrSession()


class StubPhonemes:
    def __init__(self) -> None:
        self.lengths: list[int] = []

    async def recognize(self, audio: np.ndarray) -> tuple[list[str], float]:
        self.lengths.append(len(audio))
        return ["t", "ɪ", "ŋ", "k"], 0.01


def make_fake_mic(frames: list[np.ndarray]):
    class FakeMic:
        def __init__(self, loop, device=None) -> None:
            self._q: asyncio.Queue = asyncio.Queue()
            for f in frames:
                self._q.put_nowait(f)

        def start(self) -> None:
            pass

        def stop(self) -> None:
            pass

        async def get(self) -> np.ndarray:
            return await self._q.get()

    return FakeMic


def tone(n: int) -> list[np.ndarray]:
    t = np.arange(FRAME_SAMPLES) / 16000
    f = (0.5 * np.sin(2 * np.pi * 200 * t)).astype(np.float32)
    return [f.copy() for _ in range(n)]


def quiet(n: int) -> list[np.ndarray]:
    return [np.zeros(FRAME_SAMPLES, dtype=np.float32) for _ in range(n)]


def make_ctx(mock: bool) -> server.Context:
    ctx = server.Context(vad=StubVad(), cfg=load_config(), mock=mock,
                         bank=[{"word": "think", "tier": 1, "target": "th", "ipa": ["θ"]}])
    if not mock:
        ctx.asr, ctx.phonemes = StubAsr(), StubPhonemes()
    return ctx


def run_handle(monkeypatch, frames: list[np.ndarray], mock: bool = False) -> list[dict]:
    monkeypatch.setattr(server, "MicStream", make_fake_mic(frames))
    ws = FakeWs([{"type": "start", "word": "think"}])
    asyncio.run(server.handle(ws, make_ctx(mock)))
    return ws.sent


def test_real_flow_has_no_mock_flags(monkeypatch):
    sent = run_handle(monkeypatch, quiet(5) + tone(20) + quiet(60))
    types = [m["type"] for m in sent]
    assert types[0] == "words"
    assert all("mock" not in m for m in sent)
    assert types.index("ready") < types.index("partial") < types.index("endpoint") < types.index("score")
    score = next(m for m in sent if m["type"] == "score")
    assert score["heard_ipa"] == ["t", "ɪ", "ŋ", "k"]
    assert (score["S"], score["N"]) == (1, 4)
    assert score["heard_text"] == "think"
    assert score["timing"]["first_partial_ms"] is not None


def run_with(monkeypatch, frames: list[np.ndarray]) -> tuple[list[dict], StubPhonemes]:
    monkeypatch.setattr(server, "MicStream", make_fake_mic(frames))
    ctx = make_ctx(False)
    ws = FakeWs([{"type": "start", "word": "think"}])
    asyncio.run(server.handle(ws, ctx))
    return ws.sent, ctx.phonemes


def test_jalur_b_starts_early_in_the_silence_and_is_used(monkeypatch):
    sent, ph = run_with(monkeypatch, quiet(5) + tone(20) + quiet(60))
    score = next(m for m in sent if m["type"] == "score")
    assert score["timing"]["early_start"] is True
    assert len(ph.lengths) == 1, "one inference only, started before the endpoint"


def test_speech_after_a_short_pause_drops_the_early_result(monkeypatch):
    sent, ph = run_with(monkeypatch, quiet(5) + tone(20) + quiet(7) + tone(10) + quiet(60))
    score = next(m for m in sent if m["type"] == "score")
    assert score["timing"]["early_start"] is True
    assert len(ph.lengths) == 2
    assert ph.lengths[1] > ph.lengths[0], "the used run includes the speech after the pause"


def test_score_uses_best_span_when_the_word_is_said_twice(monkeypatch):
    class Twice(StubPhonemes):
        async def recognize(self, audio):
            return ["θ", "ɪ", "ŋ", "k", "θ", "ɪ", "ŋ", "k"], 0.01

    monkeypatch.setattr(server, "MicStream", make_fake_mic(quiet(5) + tone(20) + quiet(60)))
    ctx = make_ctx(False)
    ctx.phonemes = Twice()
    ws = FakeWs([{"type": "start", "word": "think"}])
    asyncio.run(server.handle(ws, ctx))
    score = next(m for m in ws.sent if m["type"] == "score")
    assert score["per"] == 0.0 and score["focus_ok"] is True
    assert score["outside"] == 4 and score["per_full"] == 1.0


def test_listen_plays_game_words_only(monkeypatch):
    spoken = []
    monkeypatch.setattr(server.speak, "say", lambda w, slow: spoken.append((w, slow)))
    ws = FakeWs([{"type": "listen", "word": "this"}, {"type": "listen", "word": "rm -rf"}])
    asyncio.run(server.handle(ws, make_ctx(False)))
    assert spoken == [("this", True)]
    assert ws.sent[1] == {"type": "listened", "word": "this"}
    assert ws.sent[2]["type"] == "error" and "not a game word" in ws.sent[2]["detail"]


def test_mock_mode_marks_partial_and_score(monkeypatch):
    sent = run_handle(monkeypatch, quiet(5) + tone(20) + quiet(60), mock=True)
    by_type = {m["type"]: m for m in sent}
    assert by_type["score"]["mock"] is True
    assert by_type["partial"]["mock"] is True
    assert "mock" not in by_type["endpoint"]


def test_no_speech_sends_real_error_not_endpoint(monkeypatch):
    sent = run_handle(monkeypatch, quiet(400))
    types = [m["type"] for m in sent]
    assert "endpoint" not in types and "score" not in types
    err = next(m for m in sent if m["type"] == "error")
    assert err["detail"] == "timeout: no speech"
    assert "mock" not in err


def test_unknown_word_falls_back_to_default_tier():
    cfg = load_config()
    assert server.tier_for("father", cfg) == cfg.default_tier
    assert server.tier_for("think", cfg) == 1
