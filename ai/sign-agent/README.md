# sign-agent

LiveKit Agents worker that receives sign-language keypoints from the browser,
runs them through a sliding-window translator, and delivers the result as a
`sign-text` data message merged into every participant's captions panel.

---

## Quick start (local dev — outside Docker)

The rest of the stack (LiveKit, Spring, PostgreSQL, RabbitMQ, Redis, MinIO) runs
in Docker.  The sign-agent itself runs in a local venv so you get fast hot-reload
and can read logs directly.

### 1 — Prerequisites

| | |
|---|---|
| Python | 3.12+ (`python --version`) |
| Docker | stack already running (`docker compose ps`) |
| `.env` | repo-root `.env` with at least `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` |

### 2 — Create the venv and install dependencies

```powershell
cd ai\sign-agent
python -m venv .venv
.venv\Scripts\Activate.ps1          # PowerShell; use .venv\Scripts\activate.bat for cmd
pip install -r requirements.txt
```

### 3 — Environment variables

The agent reads the repo-root `.env` automatically.  The defaults below work with
the standard Docker Compose stack; only override what differs in your setup:

```dotenv
LIVEKIT_URL=ws://localhost:7880
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=secret

SIGN_BACKEND=model          # "model" = real Conformer (default); "mock" for fast dev/CI
SIGN_WINDOW_SECONDS=5.0     # model input window (120 frames @ 24fps)
SIGN_STRIDE_SECONDS=0.1     # emit cadence (2 new frames @ 24fps)
SIGN_ASSUMED_FPS=24         # must match TARGET_FPS in training pipeline
SIGN_MAX_BUFFER_SECONDS=6.0 # rolling frame-buffer cap (drop-oldest when exceeded)
MOCK_DELAY_SECONDS=0.3      # simulated inference latency in mock mode

SPRING_URL=http://localhost:8080
WORKER_SECRET=dev-worker-secret
```

### 4 — Run the agent (hot-reload dev mode)

```powershell
.venv\Scripts\python.exe agent.py dev
```

Expected startup output:
```
INFO:sign-agent: sign-agent joined room <room> (backend=mock)
INFO:sign-agent: sign-agent ready — listening for sign-keypoints
```

The agent connects to LiveKit and dispatches to every new room automatically.

### 5 — Run the unit tests

```powershell
pip install pytest
.venv\Scripts\python.exe -m pytest tests/ -v
```

Expected:
```
tests/test_keypoint_buffer.py::test_feature_dim_is_172      PASSED
tests/test_keypoint_buffer.py::test_target_fps_is_24        PASSED
tests/test_keypoint_buffer.py::test_no_window_before_enough_frames  PASSED
... (11 tests total)  PASSED in ~0.1s
```

### 6 — End-to-end smoke test

1. `docker compose up -d` (all services except sign-agent)
2. Run the sign-agent locally: `.venv\Scripts\python.exe agent.py dev`
3. Open two browser tabs, join the same room
4. In one tab, click the **sign-language button** (hands icon) in the control bar
5. Confirm:
   - Both tabs' captions panels open automatically
   - Logs show `mock translate: window=(120, 172)` every ~0.3s
   - Arabic gloss words appear in the captions panel with the `[ArSL]` badge

---

## Feature contract

| Parameter | Value |
|---|---|
| `FEATURE_DIM` | **172** (86 keypoints × (x, y)) |
| `TARGET_FPS` | **24** (matches Isharah-1000 Conformer training) |
| Window frames | **120** (5.0s × 24fps) |
| Stride frames | **2** (0.1s × 24fps) |
| Keypoint layout | right_hand(0-20) + left_hand(21-41) + lips(42-60) + pose(61-85) |
| Normalisation | body-centric: subtract shoulder mid, divide by shoulder width |
| Value range | ≈ `[-2, 2]`, zero-padded when block not detected |
| Model input | `(1, T, 172)` |

See `constants.py` and `ai/demo/realtime_conformer/test_video_inference.py`.

---

## Architecture

```
browser (signer)
  useSignKeypointPublisher.ts
    │  Float32Array batches (172 floats/frame), topic: "sign-keypoints", lossy
    ▼
sign-agent (Python, LiveKit Agents)
  agent.py  → on DataReceived
  keypoint_buffer.py  → 5s sliding window / 0.1s stride / drop-oldest
  translator.py  → MockTranslator (real Conformer plugs in here)
    │  JSON, topic: "sign-text", reliable, targeted to captionsOpen participants
    ▼
browser (all participants)
  useLiveCaptions.ts  → merged with speech captions, shown as "Name [ArSL]"
```

---

## Adding the Docker service later

Add to `docker-compose.yml` (mirroring `caption-agent`):

```yaml
sign-agent:
  build:
    context: ./ai/sign-agent
  environment:
    LIVEKIT_URL: ws://livekit-server:7880
    LIVEKIT_API_KEY: ${LIVEKIT_API_KEY:-devkey}
    LIVEKIT_API_SECRET: ${LIVEKIT_API_SECRET:-secret}
    SIGN_BACKEND: mock
    SPRING_URL: http://backend:8080
    WORKER_SECRET: ${WORKER_SECRET:-dev-worker-secret}
  depends_on:
    - livekit-server
    - backend
```

---

## Real model (`SIGN_BACKEND=model`)

The real Isharah-1000 Conformer (sign→gloss) + Gloss→Text Transformer is
implemented behind the `Translator` protocol as `ConformerTranslator`. Checkpoints
are provisioned download-if-missing from the public HF repo `A-m-r/GP_Ishara_models`
(`video_upload/`) at agent startup, then loaded per worker subprocess. See
[`docs/REALTIME_SIGN_MODEL.md`](../../docs/REALTIME_SIGN_MODEL.md) for the full
write-up (provisioning, gating/debounce, full-pipeline logging, config).

```powershell
.venv\Scripts\python.exe -m pip install -r requirements-model.txt
# set SIGN_BACKEND=model in .env, then:
.venv\Scripts\python.exe agent.py dev
```

**Remaining for end-to-end real output:** the frontend still publishes mock
keypoints — replace `_buildMockFrame()` in `useSignKeypointPublisher.ts` with real
MediaPipe Holistic at 24 FPS + body-centric normalisation matching
`normalise_sequence()` in `test_video_inference.py`.
