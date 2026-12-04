"""Tests for the two model wrappers. Model tests skip when the files are not downloaded
(run python backend/download_models.py). No accuracy claims: only behavior."""
from __future__ import annotations

from pathlib import Path

import pytest

import jalur_a
from jalur_b import ctc_collapse

TEST_WAV = jalur_a.MODEL_DIR / "test_wavs" / "0.wav"
has_zipformer = all((jalur_a.MODEL_DIR / f).exists() for f in jalur_a.FILES.values())


def test_ctc_collapse_merges_repeats_and_drops_blank():
    blank = 0
    assert ctc_collapse([0, 5, 5, 0, 5, 7, 7, 0], {blank}) == [5, 5, 7]
    assert ctc_collapse([], {blank}) == []
    assert ctc_collapse([0, 0], {blank}) == []


def test_normalize_lowercases_and_squeezes():
    assert jalur_a.normalize("  AFTER   EARLY ") == "after early"


@pytest.mark.skipif(not has_zipformer, reason="zipformer not downloaded")
def test_partials_arrive_before_the_end_and_grow():
    asr = jalur_a.StreamingAsr()
    partials, final = jalur_a.stream_file(asr, str(TEST_WAV))
    assert len(partials) >= 2, "streaming should emit several partials"
    times = [t for t, _ in partials]
    assert times == sorted(times)
    import soundfile as sf
    duration = sf.info(str(TEST_WAV)).duration
    assert times[0] < duration / 2, "first text must appear while audio is still coming"
    assert final.startswith(partials[0][1].split()[0])


@pytest.mark.skipif(not has_zipformer, reason="zipformer not downloaded")
def test_missing_model_dir_raises_clear_error(tmp_path: Path):
    with pytest.raises(FileNotFoundError, match="download_models"):
        jalur_a.model_paths(tmp_path)
