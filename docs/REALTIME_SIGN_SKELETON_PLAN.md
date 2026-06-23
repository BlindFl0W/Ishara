# Real-Time Sign Language — Skeleton Build Plan

**Status:** skeleton (everything mocked, plumbing real)
**Goal:** stand up the full transport / windowing / backpressure / fan-out / persistence path for in-meeting sign-language translation, with **no real MediaPipe** and **no real model**. The two "brains" are swapped in later behind stable interfaces.

This is the same mock-first strategy already proven by `ai/caption-agent` (`ASR_BACKEND=mock`). Wherever possible we mirror that worker's structure so the patterns are familiar and reviewed.

---

## 0. Architecture (the shape we are building)

```
Browser (signer)                     LiveKit SFU            sign-agent (server)
────────────────                     ───────────            ───────────────────
[Sign button ON]                                            join room, AutoSubscribe.NONE
  → opens captions panel locally
  → broadcasts "signing-started"  ──data──►  signing-ctrl  ──► (ignored by agent)
  → all browsers open captions panel
  → starts keypoint publisher

[MOCK MediaPipe]                                            per-signer sliding window (5s / 0.1s)
  emits Float32Array(258)   ──data──►  sign-keypoints  ──►  one in-flight inference per signer
  batched ~100ms, topic                 (lossy)             [MOCK Translator] sleep → random word
  "sign-keypoints"                                                   │
                                                                     │  topic="sign-text"
Browser (all — captions panel open)  ◄──data────────────────────────┘
  useLiveCaptions merges "captions"                        publish_data → all captionsOpen participants
  AND "sign-text" into same panel
  Signer shown as "Ahmed [ArSL]"
```

Key properties this skeleton must demonstrate:
- **Client-side feature extraction** → the agent never subscribes to video (`AutoSubscribe.NONE`).
- **Per-signer state** → one window buffer + one inference task per signer identity.
- **Backpressure** → bounded buffer, **drop-oldest**, max one inference in flight per signer.
- **Targeted delivery** → results sent to all participants with `captionsOpen=true` via `destination_identities`.
- **Unified captions panel** → sign translations appear alongside speech captions, tagged `[ArSL]`.
- **Auto-open captions** → activating the sign button broadcasts a room-wide signal; all clients open the captions panel automatically.

What it deliberately does **NOT** prove: browser↔training MediaPipe feature parity, real inference latency, segmentation quality, model accuracy. Those belong to the next slice.

---

## 1. The wire contract (FREEZE THIS FIRST)

This is the actual deliverable of the skeleton — both the frontend mock and the agent mock must agree on it.

### Keypoint message (client → agent)
- **Topic:** `sign-keypoints`
- **Reliability:** **lossy** (freshness over delivery guarantee)
- **Payload:** binary. A batch of frames concatenated as `Float32Array`. Layout:
  - `[0]` = `seq` (float, monotonic batch counter)
  - `[1]` = `frameCount` N
  - `[2 .. 2 + N*172)` = N frames × 172 floats each
- **172-float frame layout** — matches the real Isharah-1000 Conformer input (ref `ai/demo/realtime_conformer/test_video_inference.py`):
  - **86 keypoints × (x, y) = 172 floats**, body-centric-normalised, roughly in `[-2, 2]`
  - rows `0–20`   right hand  → 21 MediaPipe hand landmarks
  - rows `21–41`  left hand   → 21 MediaPipe hand landmarks
  - rows `42–60`  lips        → 19 Face Mesh lip landmarks
  - rows `61–85`  body (pose) → 25 MediaPipe pose landmarks
  - Zero-padded when a landmark block is not detected (e.g. hand out of frame)
  - **No z or visibility channels** — (x, y) only, crop-space + body-centric norm
- **Extraction pipeline (real):** MediaPipe Holistic → 1:1 crop-space → body-centric normalisation (subtract shoulder midpoint, divide by shoulder width) → flatten to 172 floats
- **Cadence:** batch every ~100ms. At `TARGET_FPS=24` this is ~2–3 frames per batch.

### Result message (agent → watchers)
- **Topic:** `sign-text`
- **Reliability:** **reliable**
- **Target:** `destination_identities` = all participants with `captionsOpen=true` in their LiveKit metadata
  - The agent reuses the same `_caption_watchers(room)` helper already used by the caption agent — no new metadata flag needed.
- **Payload:** JSON shaped to match the existing `CaptionDataMessage` interface in `useLiveCaptions.ts`:
  ```json
  { "id": "hex", "text": "word", "speakerIdentity": "42", "signerTag": "ArSL", "final": true, "seq": 123 }
  ```
  > `speakerIdentity` carries the signer's user ID (same field the caption agent uses for the speaker).
  > `signerTag` is a new optional field; `useLiveCaptions` uses it to append `[ArSL]` to the display name.

### Signing-control broadcast (client → all clients)
- **Topic:** `signing-ctrl`
- **Reliability:** **reliable**
- **Payload:** JSON
  ```json
  { "action": "start" | "stop", "signerIdentity": "42" }
  ```
- **Purpose:** when the signer clicks the sign button, their browser broadcasts this to all room participants. Every browser that receives `"start"` automatically opens its captions panel (`isCaptionsOpen = true`). The agent ignores this topic entirely.

### Sliding window params
- **Window:** `5.0 s` → at `TARGET_FPS=24` → **120 frames** per window
- **Stride:** `0.1 s` → at `TARGET_FPS=24` → **2 frames** per stride
- Implication: at stride 0.1s the agent fires up to ~10 inferences/sec per signer (every 2 new frames at 24 fps). The real Conformer cannot keep up — **this is intentional**: it is exactly what the bounded-buffer / drop-oldest / single-in-flight design must absorb.

> **Why 24 FPS?** The Isharah-1000 Conformer was trained on 24-FPS video (`TARGET_FPS = 24` in `test_video_inference.py`). The frontend must capture/resample to 24 FPS so frame count semantics match training.

---

## 2. Repo layout to create

```
ai/sign-agent/
  constants.py         # FROZEN wire contract: FEATURE_DIM=172, TARGET_FPS=24, topics, SIGNER_TAG
  config.py            # env-driven Config (mirror caption-agent/config.py)
  keypoint_buffer.py   # per-signer sliding window (5s/120fr, 0.1s/2fr stride), bounded drop-oldest
  translator.py        # Translator protocol + MockTranslator + mock_frame() helper
  callback.py          # SignCallback: batch finalized results → Spring (copy caption callback)
  agent.py             # LiveKit worker entrypoint (data-in → window → translate → forward → persist)
  requirements.txt     # livekit-agents==1.6.0, livekit==1.1.8, numpy, httpx, python-dotenv
  requirements-model.txt   # torch etc. (real model only; empty/stub for skeleton)
  Dockerfile           # mirror caption-agent Dockerfile
  README.md            # mock-first doc (mirror caption-agent README)
  tests/
    test_keypoint_buffer.py  # 11 unit tests; validates FEATURE_DIM=172, TARGET_FPS=24

frontend/ishara-front/src/pages/MeetingRoom/hooks/
  useSignKeypointPublisher.ts   # MOCK producer: emits random 258-float batches on sign-keypoints

# NO useLiveSignText.ts — sign output is merged into useLiveCaptions (see Phase 2b)

frontend/ishara-front/src/pages/MeetingRoom/hooks/useLiveCaptions.ts   [MODIFY]
  # Extend to also listen on "sign-text" topic; append [ArSL] to signer display name.

frontend/ishara-front/src/pages/MeetingRoom/MeetingRoom.tsx             [MODIFY]
  # Wire sign button toggle → useSignKeypointPublisher + signing-ctrl broadcast.
  # Handle incoming signing-ctrl messages → auto-open isCaptionsOpen.

frontend/ishara-front/src/utils/livekitMetadata.ts                      [MODIFY — if needed]
  # No new metadata flag required; agent reuses captionsOpen.
```

---

## 3. Phase-by-phase instructions

### Phase 0 — Freeze the contract
1. Create `docs/` note or constants module capturing Section 1 exactly. Define shared constants:
   - `KEYPOINT_TOPIC = "sign-keypoints"`, `SIGN_TEXT_TOPIC = "sign-text"`, `SIGNING_CTRL_TOPIC = "signing-ctrl"`
   - `FEATURE_DIM = 258`, `WINDOW_SECONDS = 5.0`, `STRIDE_SECONDS = 0.1`
2. **Do not proceed until the byte layout is fixed.** Everything else depends on it.

**Done when:** the message schema and the topics are written down and agreed.

---

### Phase 1 — Agent skeleton (server, all mock)

#### 1a. `config.py`
Copy `ai/caption-agent/config.py` and adapt:
- Same `.env` loading (repo-root `.env`).
- Fields: `livekit_url`, `livekit_api_key`, `livekit_api_secret`, `sign_backend` (`SIGN_BACKEND`, default `mock`), `window_seconds` (default `5.0`), `stride_seconds` (default `0.1`), `assumed_fps` (**default `24`** — matches `TARGET_FPS` in the training pipeline), `max_window_buffer_seconds` (default `6.0` → bound), `mock_delay_seconds` (default `0.3`), `spring_url`, `worker_secret`.
- Derive `window_frames = int(assumed_fps * window_seconds)` → **120** and `stride_frames = max(1, int(assumed_fps * stride_seconds))` → **2**.

#### 1b. `translator.py`
Mirror `transcriber.py`:
```python
@dataclass
class SignResult:
    text: str
    is_final: bool = True

class Translator(Protocol):
    def translate(self, window: np.ndarray) -> SignResult: ...   # window shape (T, 172)
    def warmup(self) -> None: ...

class MockTranslator:
    # sleeps config.mock_delay_seconds (blocking, to simulate GPU work),
    # returns a random Arabic gloss from a small vocabulary;
    # validates window shape == (T, 172) and logs per-block presence
    # (right hand / left hand / pose) and value range.

class mock_frame() -> np.ndarray:
    # Returns one (172,) float32 frame of realistic body-centric-normalised
    # keypoints in [-2, 2]; hands randomly zero-padded (~30% of frames).
    # Used by useSignKeypointPublisher.ts reference for value distribution.

def build_translator(config) -> Translator:
    # "mock" -> MockTranslator(); "model" -> NotImplementedError (Conformer slots in here).
```
The blocking sleep is deliberate — the agent calls this via `asyncio.to_thread`, so the artificial delay exercises the offload + backpressure paths exactly like real inference will.

#### 1c. `keypoint_buffer.py`
Per-signer sliding window. Requirements:
- Holds a rolling buffer of recent frames (a deque of `np.ndarray(172)` — body-centric-normalised, in `[-2, 2]`).
- **Bounded:** cap at `int(assumed_fps * max_window_buffer_seconds)` frames; pushing beyond the cap **drops the oldest** frames.
- `push(frames: np.ndarray)` appends N frames; rejects batches with wrong feature width (logs warning).
- `ready_window()` returns the latest `window_frames` as `(T, 172)` (i.e. **(120, 172)** with real params) **only after `stride_frames` (2) new frames have accumulated since the last emit**, else `None`.
- Unit-test this in isolation (it's the only non-trivial pure logic).

#### 1d. `callback.py`
Copy `ai/caption-agent/callback.py` almost verbatim → `SignCallback`. Change the endpoint to e.g. `POST {spring_url}/internal/meetings/{code}/sign-translations` and the payload keys (`signerUserId`, `text`, `producedAt`). **Optional for the skeleton** — can be a no-op stub initially.

#### 1e. `agent.py`
Mirror `ai/caption-agent/agent.py`, with these differences:
- `await ctx.connect(auto_subscribe=AutoSubscribe.NONE)` — no media subscription.
- Build one `MockTranslator` at process scope (like `TRANSCRIBER`).
- Listen for data: `@ctx.room.on("data_received")` → filter `topic == "sign-keypoints"` → decode `Float32Array` batch → route to the **per-signer** `KeypointBuffer` keyed by `participant.identity`.
- Ignore `signing-ctrl` topic — it is a browser-to-browser signal only.
- Per signer, run a worker coroutine that:
  - on each new batch, asks the buffer for `ready_window()`;
  - if a window is ready **and no inference is already in flight for this signer**, launch `asyncio.to_thread(translator.translate, window)`; otherwise **drop** (single-in-flight rule);
  - on result, `_forward_sign_text(...)` to watchers and `callback.enqueue(...)` if final.
- `_forward_sign_text`: build the JSON from Section 1 (`speakerIdentity` = signer identity, `signerTag = "ArSL"`), target `destination_identities` = `_caption_watchers(room)` (reuse the existing helper, keyed on `captionsOpen=true` in participant metadata), `topic="sign-text"`, `reliable=True`. Skip if no watchers.
- Teardown per signer on `participant_disconnected`.
- `WorkerOptions`: empty `agent_name` (auto-dispatch), `WorkerPermissions(can_publish=True, can_subscribe=True, can_publish_data=True, hidden=False)` — **copy `hidden=False`**; a hidden participant's data delivery to peers is unreliable (same footgun documented in caption-agent).

**Done when:** running `python agent.py dev` joins rooms and logs received keypoint batches.

---

### Phase 2 — Frontend mock producer + consumer

#### 2a. `useSignKeypointPublisher.ts` (MOCK producer)
- Uses `useRoomContext()` from `@livekit/components-react`.
- Accepts an `active: boolean` flag. When `true`, runs a `setInterval` (~100ms) that builds a **realistic mock `Float32Array` batch**:
  - Header: `[seq, frameCount]` (2 floats)
  - Frames: **~2–3 frames × 172 floats** per batch at ~24 fps cadence
  - Values: mostly in `[-2, 2]` (body-centric-normalised range), with hand blocks randomly zero-padded ~30% of frames to match real MediaPipe output
  ```ts
  // Each frame = 172 floats: right_hand(42) + left_hand(42) + lips(38) + pose(50)
  // Zero-pad hand blocks randomly to simulate undetected hands
  room.localParticipant.publishData(bytes, { reliable: false, topic: "sign-keypoints" });
  ```
- Clears the interval when `active` becomes `false` or the component unmounts.
- Keep it behind a clean interface so real MediaPipe Holistic (JS/WASM) drops in later by replacing only the frame source.

#### 2b. Extend `useLiveCaptions.ts` — merge sign-text into the captions panel
**No new hook or panel is created.** Instead, `useLiveCaptions` listens on **both** `"captions"` and `"sign-text"` topics and merges them into the same `LiveCaptionSegment[]` array.

Changes to `useLiveCaptions.ts`:
```ts
// Existing handler already handles topic === "captions".
// Add a branch for "sign-text":
if (topic === "sign-text") {
  // msg shape: { id, text, speakerIdentity, signerTag, final, seq }
  const name = resolveRef.current(msg.speakerIdentity) || "Participant";
  byId.set(msg.id, {
    id: msg.id,
    text: msg.text,
    speakerIdentity: msg.speakerIdentity,
    speakerName: `${name} [${msg.signerTag ?? "Sign"}]`,  // e.g. "Ahmed [ArSL]"
    spokenLanguageCode: null,
  });
}
```
The `CaptionDataMessage` interface gains an optional `signerTag?: string` field. No other UI changes are needed — the captions panel already renders any segment in the array.

#### 2c. Wire the sign button in `MeetingRoom.tsx`
Replace the existing `onRequestSigning` no-op with real state in `MeetingRoomInner`:

```ts
// New state
const [isSigningActive, setIsSigningActive] = useState(false);

// Mount the publisher hook (emits only when isSigningActive=true)
useSignKeypointPublisher(isSigningActive);

// Toggle handler — called by the sign button
const toggleSigning = useCallback(() => {
  const next = !isSigningActive;
  setIsSigningActive(next);

  // 1. Open (or close) the local captions panel
  setIsCaptionsOpen(next);

  // 2. Broadcast signing-ctrl to all room participants so their captions panels open too
  const payload = JSON.stringify({
    action: next ? "start" : "stop",
    signerIdentity: localParticipant.identity,
  });
  void room.localParticipant.publishData(
    new TextEncoder().encode(payload),
    { reliable: true, topic: "signing-ctrl" },
  );
}, [isSigningActive, localParticipant, room]);
```

Listen for incoming `signing-ctrl` broadcasts and auto-open captions:
```ts
useEffect(() => {
  const handle = (payload: Uint8Array, _p?: Participant, _k?: unknown, topic?: string) => {
    if (topic !== "signing-ctrl") return;
    try {
      const msg = JSON.parse(new TextDecoder().decode(payload)) as {
        action: "start" | "stop";
        signerIdentity: string;
      };
      if (msg.action === "start") setIsCaptionsOpen(true);
      // "stop" — leave the panel open; the user can close it manually.
    } catch { /* ignore */ }
  };
  room.on(RoomEvent.DataReceived, handle);
  return () => { room.off(RoomEvent.DataReceived, handle); };
}, [room]);
```

Pass `isSigningActive` and `toggleSigning` to `MeetingControlBar` and wire them to the existing `fa-hands-asl-interpreting` button (replacing `onRequestSigning`). The button gets a `clicked` style class when `isSigningActive` is true.

**Done when:** with the agent running, the sign button turns on, all participants' captions panels open automatically, random words appear as `"Name [ArSL]"` entries in the captions panel.

---

### Phase 3 — End-to-end wiring + backpressure proof
1. Start LiveKit + sign-agent + frontend.
2. Join a meeting as two tabs. Enable mock sign translation in one tab. Confirm:
   - Both tabs' captions panels open automatically.
   - Random words appear as `"Name [ArSL]"` in both panels.
   - Speech captions (from caption-agent) and sign results appear in the same panel, distinguished only by the `[ArSL]` tag.
3. **The critical test:** set `MOCK_DELAY_SECONDS` well above the stride period (e.g. `1.5`). Confirm the system:
   - keeps producing **fresh** results (always based on the latest window),
   - **drops** intermediate windows instead of queueing and falling further behind,
   - never grows unbounded memory (buffer cap holds).
4. Log dropped-window counts so the drop behavior is observable.

**Done when:** drop-not-lag under overload is demonstrated and logged.

---

### Phase 4 — Persistence (optional)
Enable `SignCallback`; verify finalized results POST to Spring in batches and that a backend outage does not stall the live path (best-effort, mirrors caption persistence).

---

## 4. Docker / run

### Local (fastest dev loop)
```
# 1. infra
docker compose up livekit redis backend frontend     # whatever you normally run

# 2. agent (host venv)
cd ai/sign-agent
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt
.venv/Scripts/python.exe agent.py dev                 # auto-dispatch to all rooms
```

### Docker (containerized agent needs host LAN IP for WebRTC media — same as caption-agent)
Add a `sign-agent` service to `docker-compose.yml` mirroring the `caption-agent` block (lines 156–186), under a new profile `sign`:
```yaml
  sign-agent:
    build:
      context: ./ai/sign-agent
      dockerfile: Dockerfile
    container_name: sign-agent
    environment:
      LIVEKIT_URL: ws://livekit:7880
      LIVEKIT_API_KEY: ${LIVEKIT_API_KEY:-devkey}
      LIVEKIT_API_SECRET: ${LIVEKIT_API_SECRET:-secret}
      SIGN_BACKEND: ${SIGN_BACKEND:-mock}
      SIGN_WINDOW_SECONDS: "5.0"
      SIGN_STRIDE_SECONDS: "0.1"
      MOCK_DELAY_SECONDS: ${MOCK_DELAY_SECONDS:-0.3}
      SPRING_URL: http://backend:8080
      WORKER_SECRET: ${WORKER_SECRET:-dev-worker-secret}
    depends_on:
      - livekit
    networks:
      - backend-network
    profiles: [ "sign" ]
```
Run with the host LAN IP so the container can complete ICE (same constraint documented for captions):
```
LIVEKIT_NODE_IP=192.168.x.y docker compose --profile sign up --build
```

---

## 5. Acceptance checklist
- [ ] Wire contract frozen (topics, **172-float layout** = 86 kp × (x,y), batch header, result JSON + `signerTag`).
- [ ] `sign-agent` joins rooms with `AutoSubscribe.NONE` and logs keypoint batches.
- [ ] Per-signer window emits at 5s window / 0.1s stride; buffer bounded + drop-oldest.
- [ ] Single in-flight inference per signer; excess windows dropped (counted in logs).
- [ ] Results delivered to all `captionsOpen=true` participants on `sign-text` topic.
- [ ] `FEATURE_DIM=172` and `TARGET_FPS=24` validated by unit tests.
- [ ] `useLiveCaptions` merges `sign-text` segments; signer shown as `"Name [ArSL]"`.
- [ ] Sign button: toggles `isSigningActive`, opens local captions panel, broadcasts `signing-ctrl`.
- [ ] All other clients auto-open captions panel on receiving `signing-ctrl { action: "start" }`.
- [ ] Both speech captions and sign translations appear in the same panel simultaneously.
- [ ] Backpressure proof: high `MOCK_DELAY_SECONDS` → fresh output, no lag growth, bounded memory.
- [ ] (Optional) Finalized results persist to Spring, best-effort.

## 6. Design decisions recorded

| Decision | Choice | Rationale |
|---|---|---|
| Separate sign panel vs. merged captions panel | **Merged** | Zero new UI; signer distinguished by `[ArSL]` tag |
| New `signTextOpen` metadata flag vs. reuse `captionsOpen` | **Reuse `captionsOpen`** | Agent already queries it; no metadata schema change |
| Sign button opens captions for self only vs. all | **All participants** | Sign language is a broadcast communication act; the signer's output must reach everyone |
| Auto-close captions on sign stop | **No** | Users may still want speech captions; let them close manually |
| `signing-ctrl` topic handled by agent | **No — browser-to-browser only** | Keeps agent scope minimal; agent only cares about keypoints |

## 7. Feature contract reference

From `ai/demo/realtime_conformer/test_video_inference.py`:

| Parameter | Value | Source |
|---|---|---|
| `FEATURE_DIM` | **172** | 86 keypoints × (x, y) |
| `TARGET_FPS` | **24** | `TARGET_FPS = 24` in script |
| `WINDOW_FRAMES` | **120** | 5.0 s × 24 fps |
| `STRIDE_FRAMES` | **2** | 0.1 s × 24 fps |
| Keypoints layout | right_hand(0-20) + left_hand(21-41) + lips(42-60) + pose(61-85) | `extract_86_keypoints()` |
| Normalisation | body-centric: subtract shoulder mid, divide by shoulder width | `normalise_sequence()` |
| Value range | ≈ `[-2, 2]`, zero-padded when block not detected | |
| Model input | `(1, T, 172)` tensor | `run_inference_on_chunk()` |
| Checkpoint | `epoch_0677.pt` in `checkpoints_pose_challenge/` | `DEFAULT_CHECKPOINT` |

## 8. Next slice (out of scope here)
Swap the two mocks behind their interfaces:
- `MockTranslator` → real Isharah-1000 Conformer (`epoch_0677.pt`, `input_dim=172`, CTC decode via `ctc_greedy_decode()`) + gloss → Arabic text.
- `useSignKeypointPublisher` mock source → real MediaPipe Holistic in the browser at 24 FPS, with body-centric normalisation matching `normalise_sequence()` in the training pipeline.
