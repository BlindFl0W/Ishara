# Live Captions — Caption Agent (mock-first) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up a standalone Python LiveKit "caption agent" that auto-joins meeting rooms, detects speech per participant, emits placeholder ("mock") captions, and forwards them over LiveKit's transcription stream so they appear in the meeting captions panel — proving the agent architecture end-to-end before real models, demand-gating, language fields, or persistence.

**Architecture:** A `livekit-agents` worker in `ai/caption-agent/` is auto-dispatched to each room. For every remote participant's microphone track it reads PCM frames, gates on energy VAD, buffers ~2–3s, and asks a `Transcriber` (today `MockTranscriber`) for text, which it forwards as a transcription segment attributed to that speaker. The internal logic (config, VAD, chunking, transcriber) is fully TDD'd with pytest; the version-sensitive LiveKit wiring is pinned and validated by a live smoke run. A ~15-line frontend change renders the forwarded transcriptions in the existing captions panel so the slice is visibly demoable.

**Tech Stack:** Python 3.11 + `livekit-agents` (version pinned during the spike) + numpy + python-dotenv + pytest; self-hosted LiveKit (`livekit.yaml`, keys `devkey:secret`, ws at `ws://localhost:7880`); existing React frontend `@livekit/components-react` 2.9.21 `useTranscriptions()` for display.

**Out of scope (separate follow-up plans):** demand signaling + `captionsActive` gate; real ASR models (faster-whisper / NeMo) + `spokenLanguageCode` routing; caption persistence callback; docker-compose service for the agent; translation.

---

## File Structure

New package directory `ai/caption-agent/` (flat modules, mirroring the existing `ai/production/` worker style):

- `ai/caption-agent/config.py` — env-driven `Config` dataclass (LiveKit creds/url, `ASR_BACKEND`, sample rate, chunk seconds, VAD threshold). Loads the repo-root `.env` like `ai/production/config.py`.
- `ai/caption-agent/vad.py` — `is_speech(pcm, threshold)` energy VAD (ports `ai/models/real time captioning/EgypTalk ASR/audio/vad.py`).
- `ai/caption-agent/audio_buffer.py` — `AudioChunker` accumulates per-track float32 PCM and emits fixed-size chunks.
- `ai/caption-agent/transcriber.py` — `Transcriber` protocol + `CaptionResult` + `MockTranscriber`; `build_transcriber(config)` factory (real backends raise `NotImplementedError` for now).
- `ai/caption-agent/agent.py` — `livekit-agents` worker entrypoint: per-participant audio loop → VAD → chunk → transcriber → forward transcription.
- `ai/caption-agent/requirements.txt` — runtime deps.
- `ai/caption-agent/requirements-dev.txt` — `pytest`, `numpy`.
- `ai/caption-agent/conftest.py` — empty; makes the dir importable so `tests/` can `from vad import ...`.
- `ai/caption-agent/tests/test_config.py`, `test_vad.py`, `test_audio_buffer.py`, `test_transcriber.py`.
- `ai/caption-agent/.env.example`, `ai/caption-agent/README.md`.

Frontend (one visible-render change, no logic in the agent):
- Modify `frontend/ishara-front/src/utils/captionSegments.ts` (new) — pure `mapTranscriptions(...)` util.
- Modify `frontend/ishara-front/src/pages/MeetingRoom/components/MeetingStage/MeetingStage.tsx` — render mapped transcriptions in the existing `.captions-section`.

> **Note on tests:** The Python agent uses pytest (added here, self-contained). The Spring backend is untouched by this plan. The **frontend has no test runner** (confirmed: no vitest/jest in `package.json`), so the frontend task is verified by `npm run build` (TypeScript typecheck) + a manual browser check — not a unit test.

---

## Task 1: Scaffold the agent package + TDD the config loader

**Files:**
- Create: `ai/caption-agent/conftest.py`
- Create: `ai/caption-agent/requirements-dev.txt`
- Create: `ai/caption-agent/config.py`
- Test: `ai/caption-agent/tests/test_config.py`

- [ ] **Step 1: Create the dev environment and dependency files**

Create `ai/caption-agent/requirements-dev.txt`:

```
numpy>=1.24.0
python-dotenv>=1.0.1
pytest>=8.0.0
```

Create `ai/caption-agent/conftest.py` (empty file — its presence puts the package dir on `sys.path` for pytest):

```python
# Intentionally empty: makes ai/caption-agent importable by tests.
```

- [ ] **Step 2: Create the venv and install dev deps**

Run (from `ai/caption-agent/`):

```bash
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements-dev.txt
```

Expected: installs numpy, python-dotenv, pytest with no errors.

- [ ] **Step 3: Write the failing test**

Create `ai/caption-agent/tests/test_config.py`:

```python
import os
from config import Config


def test_from_env_reads_values(monkeypatch):
    monkeypatch.setenv("LIVEKIT_URL", "ws://localhost:7880")
    monkeypatch.setenv("LIVEKIT_API_KEY", "devkey")
    monkeypatch.setenv("LIVEKIT_API_SECRET", "secret")
    monkeypatch.setenv("ASR_BACKEND", "mock")
    monkeypatch.setenv("CAPTION_CHUNK_SECONDS", "2.5")
    monkeypatch.setenv("CAPTION_VAD_THRESHOLD", "0.02")

    cfg = Config.from_env()

    assert cfg.livekit_url == "ws://localhost:7880"
    assert cfg.livekit_api_key == "devkey"
    assert cfg.livekit_api_secret == "secret"
    assert cfg.asr_backend == "mock"
    assert cfg.sample_rate == 16000
    assert cfg.chunk_seconds == 2.5
    assert cfg.vad_threshold == 0.02
    assert cfg.chunk_samples == 40000  # 16000 * 2.5


def test_from_env_defaults(monkeypatch):
    for key in ["ASR_BACKEND", "CAPTION_CHUNK_SECONDS", "CAPTION_VAD_THRESHOLD"]:
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("LIVEKIT_URL", "ws://localhost:7880")
    monkeypatch.setenv("LIVEKIT_API_KEY", "devkey")
    monkeypatch.setenv("LIVEKIT_API_SECRET", "secret")

    cfg = Config.from_env()

    assert cfg.asr_backend == "mock"      # default
    assert cfg.chunk_seconds == 2.5       # default
    assert cfg.vad_threshold == 0.01      # default
```

- [ ] **Step 4: Run the test to verify it fails**

Run (from `ai/caption-agent/`):

```bash
.venv/Scripts/python.exe -m pytest tests/test_config.py -v
```

Expected: FAIL — `ModuleNotFoundError: No module named 'config'`.

- [ ] **Step 5: Implement `config.py`**

Create `ai/caption-agent/config.py`:

```python
import os
from dataclasses import dataclass

from dotenv import load_dotenv

# Load the repo-root .env if present (same approach as ai/production/config.py).
_current_dir = os.path.dirname(os.path.abspath(__file__))
_root_dir = os.path.dirname(os.path.dirname(_current_dir))  # ai/caption-agent -> ai -> repo root
_dotenv_path = os.path.join(_root_dir, ".env")
if os.path.exists(_dotenv_path):
    load_dotenv(dotenv_path=_dotenv_path)
else:
    load_dotenv()

SAMPLE_RATE = 16000  # all ASR models expect 16kHz mono


@dataclass(frozen=True)
class Config:
    livekit_url: str
    livekit_api_key: str
    livekit_api_secret: str
    asr_backend: str
    sample_rate: int
    chunk_seconds: float
    vad_threshold: float

    @property
    def chunk_samples(self) -> int:
        return int(self.sample_rate * self.chunk_seconds)

    @classmethod
    def from_env(cls) -> "Config":
        return cls(
            livekit_url=os.getenv("LIVEKIT_URL", "ws://localhost:7880"),
            livekit_api_key=os.getenv("LIVEKIT_API_KEY", "devkey"),
            livekit_api_secret=os.getenv("LIVEKIT_API_SECRET", "secret"),
            asr_backend=os.getenv("ASR_BACKEND", "mock"),
            sample_rate=SAMPLE_RATE,
            chunk_seconds=float(os.getenv("CAPTION_CHUNK_SECONDS", "2.5")),
            vad_threshold=float(os.getenv("CAPTION_VAD_THRESHOLD", "0.01")),
        )
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `.venv/Scripts/python.exe -m pytest tests/test_config.py -v`
Expected: PASS (2 passed).

- [ ] **Step 7: Commit**

```bash
git add ai/caption-agent/conftest.py ai/caption-agent/requirements-dev.txt ai/caption-agent/config.py ai/caption-agent/tests/test_config.py
git commit -m "feat(caption-agent): scaffold package and env-driven config"
```

---

## Task 2: TDD the energy VAD

**Files:**
- Create: `ai/caption-agent/vad.py`
- Test: `ai/caption-agent/tests/test_vad.py`

- [ ] **Step 1: Write the failing test**

Create `ai/caption-agent/tests/test_vad.py`:

```python
import numpy as np
from vad import is_speech


def test_silence_is_not_speech():
    silence = np.zeros(16000, dtype=np.float32)
    assert is_speech(silence, threshold=0.01) is False


def test_loud_tone_is_speech():
    t = np.linspace(0, 1, 16000, dtype=np.float32)
    tone = (0.5 * np.sin(2 * np.pi * 220 * t)).astype(np.float32)  # RMS ~0.35
    assert is_speech(tone, threshold=0.01) is True


def test_empty_chunk_is_not_speech():
    assert is_speech(np.empty(0, dtype=np.float32), threshold=0.01) is False
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `.venv/Scripts/python.exe -m pytest tests/test_vad.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'vad'`.

- [ ] **Step 3: Implement `vad.py`**

Create `ai/caption-agent/vad.py`:

```python
import numpy as np


def is_speech(pcm: np.ndarray, threshold: float) -> bool:
    """Energy-based VAD: True when the chunk's RMS exceeds the threshold.

    Ports ai/models/real time captioning/EgypTalk ASR/audio/vad.py.
    """
    if pcm.size == 0:
        return False
    rms = float(np.sqrt(np.mean(np.square(pcm.astype(np.float64)))))
    return rms > threshold
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `.venv/Scripts/python.exe -m pytest tests/test_vad.py -v`
Expected: PASS (3 passed).

- [ ] **Step 5: Commit**

```bash
git add ai/caption-agent/vad.py ai/caption-agent/tests/test_vad.py
git commit -m "feat(caption-agent): energy-based VAD"
```

---

## Task 3: TDD the per-track audio chunker

**Files:**
- Create: `ai/caption-agent/audio_buffer.py`
- Test: `ai/caption-agent/tests/test_audio_buffer.py`

- [ ] **Step 1: Write the failing test**

Create `ai/caption-agent/tests/test_audio_buffer.py`:

```python
import numpy as np
from audio_buffer import AudioChunker


def test_emits_full_chunks_and_keeps_remainder():
    chunker = AudioChunker(chunk_samples=100)

    out = chunker.push(np.ones(60, dtype=np.float32))
    assert out == []  # not enough yet

    out = chunker.push(np.ones(70, dtype=np.float32))  # total 130 -> one chunk of 100, 30 left
    assert len(out) == 1
    assert out[0].shape[0] == 100

    out = chunker.push(np.ones(80, dtype=np.float32))  # 30 + 80 = 110 -> one more chunk, 10 left
    assert len(out) == 1
    assert out[0].shape[0] == 100


def test_multiple_chunks_in_one_push():
    chunker = AudioChunker(chunk_samples=50)
    out = chunker.push(np.ones(125, dtype=np.float32))  # 2 full chunks, 25 remainder
    assert len(out) == 2
    assert all(c.shape[0] == 50 for c in out)


def test_flush_returns_remainder_then_empty():
    chunker = AudioChunker(chunk_samples=50)
    chunker.push(np.ones(30, dtype=np.float32))
    rem = chunker.flush()
    assert rem is not None and rem.shape[0] == 30
    assert chunker.flush() is None
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `.venv/Scripts/python.exe -m pytest tests/test_audio_buffer.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'audio_buffer'`.

- [ ] **Step 3: Implement `audio_buffer.py`**

Create `ai/caption-agent/audio_buffer.py`:

```python
import numpy as np


class AudioChunker:
    """Accumulates float32 PCM for one track and emits fixed-size chunks."""

    def __init__(self, chunk_samples: int):
        if chunk_samples <= 0:
            raise ValueError("chunk_samples must be positive")
        self._chunk_samples = chunk_samples
        self._buf = np.empty(0, dtype=np.float32)

    def push(self, pcm: np.ndarray) -> list[np.ndarray]:
        self._buf = np.concatenate([self._buf, pcm.astype(np.float32)])
        chunks: list[np.ndarray] = []
        while self._buf.shape[0] >= self._chunk_samples:
            chunks.append(self._buf[: self._chunk_samples])
            self._buf = self._buf[self._chunk_samples :]
        return chunks

    def flush(self) -> np.ndarray | None:
        if self._buf.size == 0:
            return None
        out = self._buf
        self._buf = np.empty(0, dtype=np.float32)
        return out
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `.venv/Scripts/python.exe -m pytest tests/test_audio_buffer.py -v`
Expected: PASS (3 passed).

- [ ] **Step 5: Commit**

```bash
git add ai/caption-agent/audio_buffer.py ai/caption-agent/tests/test_audio_buffer.py
git commit -m "feat(caption-agent): per-track audio chunker"
```

---

## Task 4: TDD the Transcriber interface + MockTranscriber

**Files:**
- Create: `ai/caption-agent/transcriber.py`
- Test: `ai/caption-agent/tests/test_transcriber.py`

- [ ] **Step 1: Write the failing test**

Create `ai/caption-agent/tests/test_transcriber.py`:

```python
import numpy as np
import pytest
from transcriber import CaptionResult, MockTranscriber, build_transcriber
from config import Config


def _cfg(backend: str) -> Config:
    return Config(
        livekit_url="ws://localhost:7880",
        livekit_api_key="devkey",
        livekit_api_secret="secret",
        asr_backend=backend,
        sample_rate=16000,
        chunk_seconds=2.5,
        vad_threshold=0.01,
    )


def test_mock_returns_final_caption_with_language():
    t = MockTranscriber()
    pcm = np.ones(40000, dtype=np.float32)
    result = t.transcribe(pcm, language="en")
    assert isinstance(result, CaptionResult)
    assert result.is_final is True
    assert result.text  # non-empty
    assert "en" in result.text  # language is surfaced for routing visibility


def test_mock_cycles_phrases():
    t = MockTranscriber(phrases=["a", "b"])
    pcm = np.ones(10, dtype=np.float32)
    first = t.transcribe(pcm, language="en").text
    second = t.transcribe(pcm, language="en").text
    third = t.transcribe(pcm, language="en").text
    assert first != second
    assert first == third  # cycled back


def test_build_transcriber_mock():
    assert isinstance(build_transcriber(_cfg("mock")), MockTranscriber)


def test_build_transcriber_model_not_implemented_yet():
    with pytest.raises(NotImplementedError):
        build_transcriber(_cfg("model"))
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `.venv/Scripts/python.exe -m pytest tests/test_transcriber.py -v`
Expected: FAIL — `ModuleNotFoundError: No module named 'transcriber'`.

- [ ] **Step 3: Implement `transcriber.py`**

Create `ai/caption-agent/transcriber.py`:

```python
import logging
from dataclasses import dataclass
from typing import Protocol

import numpy as np

from config import Config

logger = logging.getLogger("caption-agent.transcriber")


@dataclass
class CaptionResult:
    text: str
    is_final: bool = True


class Transcriber(Protocol):
    def transcribe(self, pcm: np.ndarray, language: str) -> CaptionResult: ...


class MockTranscriber:
    """Returns placeholder text; logs the language so routing is observable."""

    _DEFAULT_PHRASES = [
        "[mock caption] hello everyone",
        "[mock caption] can you hear me",
        "[mock caption] testing one two three",
    ]

    def __init__(self, phrases: list[str] | None = None):
        self._phrases = phrases or list(self._DEFAULT_PHRASES)
        self._i = 0

    def transcribe(self, pcm: np.ndarray, language: str) -> CaptionResult:
        phrase = self._phrases[self._i % len(self._phrases)]
        self._i += 1
        logger.info("mock transcribe: lang=%s samples=%d", language, pcm.shape[0])
        return CaptionResult(text=f"{phrase} ({language})", is_final=True)


def build_transcriber(config: Config) -> Transcriber:
    if config.asr_backend == "mock":
        return MockTranscriber()
    # Real backends (faster-whisper EN, NeMo EGY) arrive in the "real ASR models" plan.
    raise NotImplementedError(
        f"ASR_BACKEND={config.asr_backend!r} not implemented yet; use ASR_BACKEND=mock"
    )
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `.venv/Scripts/python.exe -m pytest tests/test_transcriber.py -v`
Expected: PASS (4 passed).

- [ ] **Step 5: Run the whole suite**

Run: `.venv/Scripts/python.exe -m pytest -v`
Expected: PASS (all tests from Tasks 1–4).

- [ ] **Step 6: Commit**

```bash
git add ai/caption-agent/transcriber.py ai/caption-agent/tests/test_transcriber.py
git commit -m "feat(caption-agent): Transcriber interface and MockTranscriber"
```

---

## Task 5: LiveKit wiring spike — pin the version and confirm the API

This task resolves the version-sensitive LiveKit Agents API by running it for real, **before** writing `agent.py`. `livekit-agents` has changed across versions (the high-level `AgentSession` auto-publishes transcriptions; `publish_transcription` is deprecated in favor of the `lk.transcription` text stream). We confirm the exact symbols available in the installed version, then pin them.

**Files:**
- Create: `ai/caption-agent/requirements.txt`
- Create: `ai/caption-agent/SPIKE_NOTES.md` (scratch notes; delete or fold into README later)

- [ ] **Step 1: Install livekit-agents and record the version**

Run (from `ai/caption-agent/`):

```bash
.venv/Scripts/python.exe -m pip install "livekit-agents" "livekit"
.venv/Scripts/python.exe -m pip show livekit-agents livekit | grep -i version
```

Write the exact installed versions into `ai/caption-agent/requirements.txt`:

```
livekit-agents==<paste version>
livekit==<paste version>
numpy>=1.24.0
python-dotenv>=1.0.1
```

- [ ] **Step 2: Confirm the three APIs this plan depends on**

In a Python REPL (`.venv/Scripts/python.exe`), confirm and write the exact import paths/signatures into `SPIKE_NOTES.md`:

1. **Worker entrypoint:** `from livekit.agents import cli, WorkerOptions, JobContext` (or `Worker`/`JobRequest` equivalents in the installed version). Confirm how `cli.run_app(WorkerOptions(entrypoint_fnc=...))` is invoked and how the room is reached from the job context (e.g. `ctx.connect()` then `ctx.room`).
2. **Per-track audio frames:** `from livekit import rtc` then `rtc.AudioStream(track)` async-iterating `AudioFrameEvent` with `.frame.data` (int16 PCM), `.frame.sample_rate`, `.frame.num_channels`. Confirm the resample helper (e.g. `rtc.AudioResampler`) for converting to 16 kHz mono.
3. **Forwarding a transcription segment** attributed to a speaker. Confirm whichever is present in this version:
   - `room.local_participant.publish_transcription(rtc.Transcription(participant_identity=..., track_sid=..., segments=[rtc.TranscriptionSegment(...)]))`, **or**
   - the agents `STTSegmentsForwarder(room=..., participant=..., track=...)` helper, **or**
   - the text-stream API `room.local_participant.send_text(..., topic="lk.transcription", attributes={"lk.transcribed_track_id": track_sid})`.

   Record the exact one available. This is the single call `agent.py` Task 6 must use.

- [ ] **Step 3: Minimal end-to-end forward (smoke)**

Write a throwaway `spike.py` that: starts a worker, on job connects to the room, and once per ~3 seconds publishes a hardcoded transcription segment (`"spike test"`) attributed to the first remote participant whose mic track is subscribed — using the confirmed forwarding call. Run it:

```bash
.venv/Scripts/python.exe spike.py dev
```

Then start the LiveKit stack and join a meeting from the frontend with another browser publishing audio.

- [ ] **Step 4: Verify the segment reaches a client**

In the joined browser's devtools console, run:

```js
// Replace `room` with the LiveKit Room instance if not global; or temporarily add this listener in code.
window.addEventListener("livekit-transcription-debug", e => console.log(e.detail));
```

Or, simplest: in `MeetingRoom.tsx` temporarily log `useTranscriptions()` output. Expected: the `"spike test"` text appears in the transcription data within a few seconds of the agent connecting, attributed to the speaking participant's identity.

- [ ] **Step 5: Commit the pinned requirements + notes**

```bash
git add ai/caption-agent/requirements.txt ai/caption-agent/SPIKE_NOTES.md
git commit -m "chore(caption-agent): pin livekit-agents and confirm transcription API (spike)"
```

> If auto-dispatch does not deliver a job to the worker on the self-hosted server, record it in `SPIKE_NOTES.md` and use explicit dispatch from the backend later; for this plan, the `dev` worker connecting to the room is sufficient to validate forwarding.

---

## Task 6: Implement `agent.py` — per-track mock caption pipeline

Wire the tested components (config, VAD, chunker, transcriber) to the LiveKit API symbols confirmed in Task 5. Use the **exact forwarding call and audio-frame API recorded in `SPIKE_NOTES.md`**; the code below uses the most common current symbols — adjust names only where the spike noted a difference.

**Files:**
- Create: `ai/caption-agent/agent.py`

- [ ] **Step 1: Implement the worker entrypoint and per-track loop**

Create `ai/caption-agent/agent.py`:

```python
import asyncio
import json
import logging

import numpy as np
from livekit import rtc
from livekit.agents import JobContext, WorkerOptions, cli

from audio_buffer import AudioChunker
from config import Config
from transcriber import build_transcriber
from vad import is_speech

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("caption-agent")

CONFIG = Config.from_env()
TARGET_RATE = CONFIG.sample_rate  # 16000


def _participant_language(participant: rtc.RemoteParticipant) -> str:
    """Read captionLanguageCode from existing participant metadata; default 'en'.

    (spokenLanguageCode-based routing arrives in the language-fields plan.)
    """
    try:
        meta = json.loads(participant.metadata or "{}")
        return meta.get("captionLanguageCode") or "en"
    except (json.JSONDecodeError, AttributeError):
        return "en"


async def _caption_track(
    ctx: JobContext,
    participant: rtc.RemoteParticipant,
    track: rtc.Track,
) -> None:
    transcriber = build_transcriber(CONFIG)
    chunker = AudioChunker(chunk_samples=CONFIG.chunk_samples)
    resampler = rtc.AudioResampler(input_rate=0, output_rate=TARGET_RATE)  # input set per-frame below
    language = _participant_language(participant)
    logger.info("captioning track %s from %s (lang=%s)", track.sid, participant.identity, language)

    audio_stream = rtc.AudioStream(track)
    async for event in audio_stream:
        frame = event.frame
        # int16 PCM -> float32 [-1, 1], mono, 16kHz
        samples = np.frombuffer(frame.data, dtype=np.int16).astype(np.float32) / 32768.0
        if frame.num_channels > 1:
            samples = samples.reshape(-1, frame.num_channels).mean(axis=1)
        if frame.sample_rate != TARGET_RATE:
            samples = _resample(samples, frame.sample_rate, TARGET_RATE)

        for chunk in chunker.push(samples):
            if not is_speech(chunk, CONFIG.vad_threshold):
                continue
            result = transcriber.transcribe(chunk, language=language)
            if result.text:
                await _forward_caption(ctx, participant, track, result.text, result.is_final)


def _resample(samples: np.ndarray, src_rate: int, dst_rate: int) -> np.ndarray:
    if src_rate == dst_rate:
        return samples
    n_out = int(round(samples.shape[0] * dst_rate / src_rate))
    if n_out <= 0:
        return np.empty(0, dtype=np.float32)
    x_old = np.linspace(0.0, 1.0, samples.shape[0], dtype=np.float32)
    x_new = np.linspace(0.0, 1.0, n_out, dtype=np.float32)
    return np.interp(x_new, x_old, samples).astype(np.float32)


async def _forward_caption(
    ctx: JobContext,
    participant: rtc.RemoteParticipant,
    track: rtc.Track,
    text: str,
    is_final: bool,
) -> None:
    """Publish a transcription segment attributed to `participant`.

    Use the exact call confirmed in SPIKE_NOTES.md (Task 5). This is the
    publish_transcription form; swap for STTSegmentsForwarder/send_text if the
    pinned version differs.
    """
    segment = rtc.TranscriptionSegment(
        id=rtc.utils.misc.shortuuid("seg_"),
        text=text,
        start_time=0,
        end_time=0,
        final=is_final,
        language="",
    )
    transcription = rtc.Transcription(
        participant_identity=participant.identity,
        track_sid=track.sid,
        segments=[segment],
    )
    await ctx.room.local_participant.publish_transcription(transcription)


async def entrypoint(ctx: JobContext) -> None:
    await ctx.connect(auto_subscribe=rtc.AutoSubscribe.AUDIO_ONLY)
    logger.info("caption agent joined room %s (backend=%s)", ctx.room.name, CONFIG.asr_backend)

    @ctx.room.on("track_subscribed")
    def on_track_subscribed(track, publication, participant):
        if track.kind == rtc.TrackKind.KIND_AUDIO:
            asyncio.create_task(_caption_track(ctx, participant, track))

    # Cover tracks already present before this handler was attached.
    for participant in ctx.room.remote_participants.values():
        for pub in participant.track_publications.values():
            if pub.track and pub.track.kind == rtc.TrackKind.KIND_AUDIO:
                asyncio.create_task(_caption_track(ctx, participant, pub.track))


if __name__ == "__main__":
    cli.run_app(WorkerOptions(entrypoint_fnc=entrypoint))
```

- [ ] **Step 2: Reconcile with the pinned API**

Cross-check every `livekit`/`livekit.agents` symbol used above against `SPIKE_NOTES.md`. Fix any names the spike recorded differently (most likely: `AutoSubscribe` location, `AudioResampler` constructor, the `publish_transcription`/segment constructor, and `track_publications` accessor). The numpy/VAD/chunker/transcriber calls are already proven by Tasks 1–4.

- [ ] **Step 3: Run the agent against the local stack (smoke)**

Start infra and the agent:

```bash
docker compose up -d livekit redis postgres backend frontend
.venv/Scripts/python.exe agent.py dev
```

Expected log lines: "caption agent joined room <code>" and repeated "mock transcribe: lang=en ..." while a participant speaks.

- [ ] **Step 4: Confirm no crash on join/leave**

Join from two browsers (one speaking), then have the speaker leave and rejoin. Expected: the agent keeps running, logs new track subscriptions, and does not raise unhandled exceptions.

- [ ] **Step 5: Commit**

```bash
git add ai/caption-agent/agent.py
git commit -m "feat(caption-agent): per-track mock caption pipeline over LiveKit"
```

---

## Task 7: Render forwarded transcriptions in the captions panel

Make the mock captions visible. The frontend has **no test runner**, so this task is verified by `npm run build` (typecheck) + a manual browser check. Logic is isolated in a pure mapping util.

**Files:**
- Create: `frontend/ishara-front/src/utils/captionSegments.ts`
- Modify: `frontend/ishara-front/src/pages/MeetingRoom/components/MeetingStage/MeetingStage.tsx`

- [ ] **Step 1: Add the pure mapping util**

Create `frontend/ishara-front/src/utils/captionSegments.ts`:

```ts
import type { TextStreamData } from "@livekit/components-react";

export interface LiveCaptionSegment {
  id: string;
  text: string;
  speakerIdentity: string;
  speakerName: string;
}

/**
 * Map raw LiveKit transcription stream data into display segments,
 * resolving the speaker name from the participant identity.
 *
 * NOTE: confirm the TextStreamData field names during the manual check
 * (Step 4) and adjust the accessors below if the installed shape differs.
 */
export function mapTranscriptions(
  transcriptions: TextStreamData[],
  resolveName: (identity: string) => string,
  limit = 50,
): LiveCaptionSegment[] {
  return transcriptions
    .map((t, i) => {
      const identity = t.participantInfo?.identity ?? "";
      return {
        id: t.streamInfo?.id ?? String(i),
        text: t.text ?? "",
        speakerIdentity: identity,
        speakerName: resolveName(identity) || "Participant",
      };
    })
    .filter((s) => s.text.trim().length > 0)
    .slice(-limit);
}
```

- [ ] **Step 2: Render in `MeetingStage.tsx`**

In `frontend/ishara-front/src/pages/MeetingRoom/components/MeetingStage/MeetingStage.tsx`, import the hook + util at the top:

```tsx
import { useTranscriptions } from "@livekit/components-react";
import { mapTranscriptions } from "../../../../utils/captionSegments";
```

Inside the component (near the existing `getTileInfo` memo), derive segments:

```tsx
const transcriptions = useTranscriptions();
const captionSegments = mapTranscriptions(
  transcriptions,
  (identity) => getTileInfo(identity).name,
);
```

Replace the static placeholder block (the `.captions-section` inner content, currently the single "Live captions will appear here…" `message-row`) with:

```tsx
{captionSegments.length === 0 ? (
  <div className={`${styles["message-row"]} ${styles.local}`}>
    <div className={`${styles.avatar} ${styles["local-avatar"]}`}>S</div>
    <div className={styles["message-content"]}>
      <span className={styles["sender-name"]}>System</span>
      <div className={styles["message-text"]}>
        Live captions will appear here when participants speak.
      </div>
    </div>
  </div>
) : (
  captionSegments.map((seg) => (
    <div key={seg.id} className={`${styles["message-row"]} ${styles.remote}`}>
      <div className={styles.avatar}>{seg.speakerName.charAt(0).toUpperCase()}</div>
      <div className={styles["message-content"]}>
        <span className={styles["sender-name"]}>{seg.speakerName}</span>
        <div className={styles["message-text"]}>{seg.text}</div>
      </div>
    </div>
  ))
)}
```

- [ ] **Step 3: Typecheck / build**

Run (from `frontend/ishara-front/`):

```bash
npm run build
```

Expected: TypeScript compiles with no errors. If `TextStreamData`, `participantInfo`, or `streamInfo` field names mismatch, fix the accessors in `captionSegments.ts` to match the installed `@livekit/components-react` 2.9.21 typings, then rebuild.

- [ ] **Step 4: Manual end-to-end check**

With the agent running (Task 6) and the stack up: join a meeting in two browsers, set a caption language and open the captions panel (CC button), and have the other participant speak. Expected: `[mock caption] …` lines appear in the panel within ~2–3s, labeled with the **speaker's name**, only while they speak.

- [ ] **Step 5: Commit**

```bash
git add frontend/ishara-front/src/utils/captionSegments.ts frontend/ishara-front/src/pages/MeetingRoom/components/MeetingStage/MeetingStage.tsx
git commit -m "feat(meeting): render live transcription segments in captions panel"
```

---

## Task 8: Docs + env example

**Files:**
- Create: `ai/caption-agent/.env.example`
- Create: `ai/caption-agent/README.md`

- [ ] **Step 1: Write `.env.example`**

Create `ai/caption-agent/.env.example`:

```
# Reuses the repo-root .env automatically; these are the caption-agent-specific knobs.
LIVEKIT_URL=ws://localhost:7880
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=secret
ASR_BACKEND=mock
CAPTION_CHUNK_SECONDS=2.5
CAPTION_VAD_THRESHOLD=0.01
```

- [ ] **Step 2: Write `README.md`**

Create `ai/caption-agent/README.md` documenting: purpose (mock-first caption agent), setup (`python -m venv .venv`; install `requirements.txt`), run (`.venv/Scripts/python.exe agent.py dev`), test (`.venv/Scripts/python.exe -m pytest -v`), and the explicit note that real models, demand-gating, persistence, and dockerization are tracked in follow-up plans. Fold the relevant `SPIKE_NOTES.md` findings (pinned versions, confirmed API symbols) into this README and delete `SPIKE_NOTES.md`.

- [ ] **Step 3: Final full test run**

Run (from `ai/caption-agent/`): `.venv/Scripts/python.exe -m pytest -v`
Expected: all unit tests pass.

- [ ] **Step 4: Commit**

```bash
git add ai/caption-agent/.env.example ai/caption-agent/README.md
git rm ai/caption-agent/SPIKE_NOTES.md
git commit -m "docs(caption-agent): env example and README"
```

---

## Self-Review

**Spec coverage (against `docs/LIVE_CAPTIONS.md`, Phase-1 agent slice):**
- Server-side agent subscribing per-speaker → Tasks 5–6. ✅
- ASR once per speaker, attributed → `_caption_track` per track + `publish_transcription(participant_identity=...)` → Task 6. ✅
- Mock backend swaps only the `Transcriber` text → `build_transcriber` / `MockTranscriber` → Task 4. ✅
- Frontend render via `useTranscriptions()` → Task 7. ✅
- VAD gating (captions only while speaking) → Tasks 2 + 6. ✅
- Deferred by design (separate plans, called out in scope): `captionsActive` demand gate, real models + `spokenLanguageCode` routing, persistence callback + `WORKER_SECRET`, docker-compose service. ✅ (intentional gaps)

**Placeholder scan:** No "TODO"/"TBD". The only deferred specifics are third-party LiveKit symbol names, which Task 5 pins explicitly via a runnable spike + `SPIKE_NOTES.md` — not hand-waving.

**Type consistency:** `Config` fields (Task 1) are reused unchanged in Tasks 4 & 6. `CaptionResult{text,is_final}` (Task 4) is consumed in Task 6. `AudioChunker.push/flush` (Task 3) used in Task 6. `LiveCaptionSegment` (Task 7) is frontend-only and self-contained.

---

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-06-15-live-captions-agent-mock.md`. Two execution options:

1. **Subagent-Driven (recommended)** — I dispatch a fresh subagent per task, review between tasks, fast iteration.
2. **Inline Execution** — Execute tasks in this session using executing-plans, batch execution with checkpoints.

Which approach?
