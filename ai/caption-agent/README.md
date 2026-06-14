# Caption Agent (mock-first)

A standalone [LiveKit Agents](https://docs.livekit.io/agents/) worker that produces live meeting
captions. It subscribes to each speaker's audio track in the SFU, gates on energy VAD, buffers
~2–3s, asks a `Transcriber` for text, and forwards the result over LiveKit's transcription stream
(`lk.transcription`, rendered by the frontend via `useTranscriptions()`), attributed to the
speaking participant.

This is the **mock-first** slice: `ASR_BACKEND=mock` returns placeholder text so the whole
pipeline can be exercised without model weights. Real models (faster-whisper EN, NeMo EGY),
the demand/`captionsActive` gate, persistence, translation, and a docker-compose service are
tracked in follow-up plans (see `docs/LIVE_CAPTIONS.md`).

## Layout
- `config.py` — env-driven config (`Config.from_env`)
- `vad.py` — energy VAD (`is_speech`)
- `audio_buffer.py` — per-track `AudioChunker`
- `transcriber.py` — `Transcriber` protocol, `CaptionResult`, `MockTranscriber`, `build_transcriber`
- `agent.py` — LiveKit worker entrypoint (per-track audio → VAD → chunk → transcribe → forward)
- `tests/` — pytest unit tests for the pure logic

## Setup
```
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt        # runtime
.venv/Scripts/python.exe -m pip install -r requirements-dev.txt    # tests
```
Config is read from the repo-root `.env` (reusing `LIVEKIT_API_KEY`/`LIVEKIT_API_SECRET`) plus
the knobs in `.env.example`.

## Run
```
.venv/Scripts/python.exe agent.py dev                  # auto-dispatch to all rooms
.venv/Scripts/python.exe agent.py connect --room CODE  # dispatch into one room (testing)
```

## Test
```
.venv/Scripts/python.exe -m pytest -v
```

## Confirmed API (spike, 2026-06-15)
- `livekit-agents==1.6.0`, `livekit==1.1.8`.
- `rtc.AudioStream(track, sample_rate=16000, num_channels=1)` resamples + downmixes for us;
  `frame.data` is int16 → `np.frombuffer(bytes(frame.data), dtype=np.int16)`.
- Forward: `room.local_participant.publish_transcription(rtc.Transcription(participant_identity,`
  `track_sid, [rtc.TranscriptionSegment(id, text, start_time, end_time, language, final)]))`.
- `agents.AutoSubscribe.AUDIO_ONLY`; an empty `agent_name` ⇒ automatic dispatch to every room.
- Participant identity == backend user id; participant metadata carries `captionLanguageCode`.

## Known limitation (deferred — see the "live media verification" task)
The worker registers and is dispatched, but on **Windows + Docker Desktop** the native libwebrtc
media connection to the dockerized LiveKit times out (`wait_pc_connection timed out`) even though
browsers on the same host connect fine. The audio→forward path is therefore **unverified at
runtime here**. Verify on Linux/Cloud, or by running the agent **containerized on
`backend-network`** with LiveKit `node-ip` configured for in-network media.
