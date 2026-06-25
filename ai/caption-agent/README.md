# Caption Agent (mock-first)

A standalone [LiveKit Agents](https://docs.livekit.io/agents/) worker that produces live meeting
captions. It subscribes to each speaker's audio track in the SFU, gates on energy VAD, buffers
~2–3s, asks a `Transcriber` for text, and forwards the result over LiveKit's transcription stream
(`lk.transcription`, rendered by the frontend via `useTranscriptions()`), attributed to the
speaking participant.

`ASR_BACKEND=mock` (the default) returns placeholder text so the whole pipeline can be exercised
without model weights — used for dev/CI. `ASR_BACKEND=model` runs the real models, routed by the
speaker's spoken language: **EN → faster-whisper `base.en`** (CPU int8), **EGY → NeMo
EgypTalk-ASR-v2** (CPU-viable). Each model loads lazily on first use, so a room with only English
speakers never pays the NeMo download/load. Translation across languages is a later slice (see
`docs/LIVE_CAPTIONS.md`).

**Demand gate:** the agent only transcribes while `room.metadata.captionsActive` is true. The
backend sets that flag when at least one participant opens its captions panel (STOMP
`/app/meeting/{code}/captions/{subscribe,unsubscribe}`) and clears it after a short grace
period once the last watcher leaves. With no watchers the agent still joins, subscribes, and
runs VAD, but produces no captions.

**Persistence:** finalized utterances are batched and POSTed to
`POST {SPRING_URL}/internal/meetings/{code}/captions` with an `X-Worker-Secret` header (one row
per utterance: speaker, spoken language, text, spokenAt). This is decoupled from the live display
path and best-effort — a backend outage drops rows but never stalls captions.

## Layout
- `config.py` — env-driven config (`Config.from_env`)
- `vad.py` — energy VAD (`is_speech`)
- `audio_buffer.py` — per-track `AudioChunker`
- `transcriber.py` — `Transcriber` protocol, `CaptionResult`, `MockTranscriber`, `WhisperTranscriber`
  (EN), `NemoTranscriber` (EGY), `RoutingTranscriber` (by spoken language), `build_transcriber`
- `callback.py` — `CaptionCallback`: batches finalized utterances → Spring persistence endpoint
- `agent.py` — LiveKit worker entrypoint (per-track audio → VAD → chunk → transcribe → forward → persist)
- `tests/` — pytest unit tests for the pure logic

## Setup
```
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt        # runtime (mock)
.venv/Scripts/python.exe -m pip install -r requirements-dev.txt    # tests
.venv/Scripts/python.exe -m pip install -r requirements-model.txt  # real models (ASR_BACKEND=model)
```
`requirements-model.txt` (faster-whisper, NeMo, torch, …) is kept separate so the default mock
path stays light; install it only for `ASR_BACKEND=model`. In Docker, build the agent image with
`--build-arg INSTALL_MODELS=true` to bake those deps in.

Config is read from the repo-root `.env` (reusing `LIVEKIT_API_KEY`/`LIVEKIT_API_SECRET`) plus
the knobs in `.env.example`. Model selection: `ASR_BACKEND` (`mock`|`model`), with optional
overrides `WHISPER_MODEL_SIZE`, `WHISPER_DEVICE`, `WHISPER_COMPUTE_TYPE`, `WHISPER_BEAM_SIZE`,
`NEMO_MODEL_ID`, `NEMO_MODEL_FILE`.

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
- Participant identity == backend user id; participant metadata carries `spokenLanguageCode`
  (the language the participant speaks), which selects the ASR model for their track.

## Run in Docker (for live media)
The `caption-agent` compose service joins on `backend-network` and is opt-in via the `captions`
profile. The catch is WebRTC media: LiveKit advertises ICE candidates at its `--node-ip`. With
`127.0.0.1`, a host browser connects but the **containerized** agent cannot — a native libwebrtc
client in a Linux container can't use a loopback remote candidate (`wait_pc_connection timed
out`). The fix is to advertise the **host LAN IP**, which both the host browser and the agent
container can reach:

```
# find your LAN IP first (Windows: `ipconfig` → IPv4 Address of your active adapter)
LIVEKIT_NODE_IP=192.168.x.y docker compose --profile captions up --build
```

Start the stack before joining a meeting so the worker is registered when the room is dispatched.
The default `docker compose up` (no profile, no `LIVEKIT_NODE_IP`) keeps `node-ip=127.0.0.1` and
does not build or run the agent.

The agent joins **hidden** (`WorkerPermissions(hidden=True)`), so it is not shown as a
participant tile and not counted.
