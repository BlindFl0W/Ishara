# Real-Time Sign Language — Skeleton (current state)

**Status:** ✅ Skeleton complete and verified. Everything is mocked at the two
"brain" ends (MediaPipe extraction + ML model); all transport, windowing,
backpressure, fan-out, and persistence plumbing is real and tested.

This mirrors the mock-first strategy already proven by `ai/caption-agent`
(`ASR_BACKEND=mock`). The two mocks swap out behind stable interfaces in the next slice.

> Supersedes the old `REALTIME_SIGN_SKELETON_PLAN.md`. Where the plan and the
> code disagreed, **the code is authoritative** — the plan carried two stale values
> (`FEATURE_DIM=258` and `AutoSubscribe.NONE`) that were corrected during the build.

---

## 1. What runs end-to-end today

```
Browser (signer)                       LiveKit SFU              sign-agent (server)
────────────────                       ───────────              ───────────────────
click hands button                                              join room, SUBSCRIBE_NONE
 → useSignKeypointPublisher(active)                             (never subscribes to media)
 → MOCK Float32Array(172/frame) ──data──► sign-keypoints ──►   per-signer KeypointBuffer
   batch ~100ms, lossy                     (lossy)              5s window / 0.1s stride / drop-oldest
 → broadcast signing-ctrl ──data──► signing-ctrl ──► (ignored by agent; browser-only)
                                                                MockTranslator (sleep → random ArSL gloss)
                                                                single in-flight per signer; excess dropped
                                                                         │ topic "sign-text", reliable,
                                                                         │ targeted to captionsOpen watchers
Browser (all, captions open) ◄──data─────────────────────────────────────┘
 useLiveCaptions merges "captions" + "sign-text"               (best-effort) SignCallback → Spring POST
 signer shown as "Name [ArSL]"
```

Demonstrated properties:
- **Client-side feature extraction** — agent joins with `AutoSubscribe.SUBSCRIBE_NONE`, never touches video.
- **Per-signer state** — one `KeypointBuffer` + one worker coroutine per participant identity.
- **Backpressure** — bounded buffer (drop-oldest) + at most one inference in flight per signer; surplus windows are dropped and counted, not queued.
- **Targeted delivery** — results go only to participants with `captionsOpen=true` (reuses the caption agent's metadata flag; no new flag).
- **Unified panel** — sign output appears alongside speech captions, tagged `[ArSL]`.
- **Auto-open** — the signer's `signing-ctrl` broadcast opens every participant's captions panel.

Deliberately **not** proven (next slice): browser↔training MediaPipe parity, real
inference latency, segmentation quality, model accuracy.

---

## 2. Frozen wire contract

Single source of truth: `ai/sign-agent/constants.py` (server) and the matching
constants block at the top of `useSignKeypointPublisher.ts` (client). Keep them in sync.

### Keypoint message — client → agent
- **Topic** `sign-keypoints`, **lossy** (freshness over delivery).
- **Payload** binary, little-endian `Float32Array`:
  - `[0]` `seq` — monotonic batch counter
  - `[1]` `frameCount` N
  - `[2 .. 2+N*172)` — N frames × **172 floats**
- **172-float frame** = **86 keypoints × (x, y)**, body-centric-normalised (~`[-2, 2]`):
  - rows `0–20` right hand · `21–41` left hand · `42–60` lips · `61–85` body pose
  - no z / visibility; zero-padded when a block isn't detected
- **Cadence** ~100 ms batches; at `TARGET_FPS=24` → ~2 frames/batch.

### Result message — agent → watchers
- **Topic** `sign-text`, **reliable**, targeted to `captionsOpen=true` identities.
- **Payload** JSON, compatible with `CaptionDataMessage`:
  ```json
  { "id": "hex", "text": "word", "speakerIdentity": "42", "signerTag": "ArSL", "final": true, "seq": 123 }
  ```

### Signing-control — client → all clients
- **Topic** `signing-ctrl`, **reliable**, `{ "action": "start" | "stop", "signerIdentity": "42" }`.
- Browser-to-browser only; the agent ignores this topic.

### Sliding window
| Param | Value | Derivation |
|---|---|---|
| Window | 5.0 s → **120 frames** | `assumed_fps × window_seconds` |
| Stride | 0.1 s → **2 frames** | `max(1, assumed_fps × stride_seconds)` |
| Buffer cap | 6.0 s → **144 frames** | `assumed_fps × max_window_buffer_seconds` (drop-oldest) |

At stride 2 frames the buffer can request ~10 windows/sec/signer; the
single-in-flight rule absorbs the overload by dropping, not lagging.

---

## 3. Files

### Server — `ai/sign-agent/`
| File | Role |
|---|---|
| `constants.py` | FROZEN contract: `FEATURE_DIM=172`, `TARGET_FPS=24`, topics, layout, `SIGNER_TAG="ArSL"` |
| `config.py` | env-driven `Config` (mirrors caption-agent); derives `window_frames`/`stride_frames`/`max_buffer_frames` |
| `keypoint_buffer.py` | per-signer sliding window; bounded drop-oldest; stride-gated `ready_window()` |
| `translator.py` | `Translator` protocol + `MockTranslator` (blocking sleep → random ArSL gloss) + `mock_frame()` + `build_translator()` |
| `callback.py` | `SignCallback` — batches finalized results, POSTs to Spring, best-effort |
| `agent.py` | LiveKit worker: decode batch → per-signer buffer → `to_thread(translate)` → forward + enqueue |
| `tests/test_keypoint_buffer.py` | **15 tests, all passing**; asserts `FEATURE_DIM=172` / `TARGET_FPS=24`, stride gating, drop-oldest, wrong-width rejection |
| `Dockerfile` · `requirements.txt` · `requirements-model.txt` · `README.md` · `conftest.py` | packaging / docs |

### Frontend — `frontend/ishara-front/src/pages/MeetingRoom/`
| File | Change |
|---|---|
| `hooks/useSignKeypointPublisher.ts` | **NEW** mock producer — emits 172-float batches on `sign-keypoints` while `active` |
| `hooks/useLiveCaptions.ts` | extended to also consume `sign-text`; renders signer as `"Name [ArSL]"` |
| `MeetingRoom.tsx` | `isSigningActive` state, mounts publisher, `toggleSigning` (broadcasts `signing-ctrl`, opens panel), listener auto-opens panel on remote `start` |
| `components/MeetingControlBar/MeetingControlBar.tsx` | hands button wired to `onToggleSigning` / `isSigningActive` (replaces the old `onRequestSigning` no-op); `clicked` style when active |

No new caption panel and no new metadata flag were needed — both were merged into existing machinery (recorded design decisions, see §6).

---

## 4. Run it

### Local (recommended dev loop)
```powershell
docker compose up -d                 # LiveKit, backend, frontend, etc.
cd ai\sign-agent
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe agent.py dev   # auto-dispatch to every room
```
Then open two browser tabs in one meeting, click the hands button in one. Both
panels open; Arabic glosses appear as `"Name [ArSL]"`; agent logs
`mock translate: window=(120, 172)` each cycle.

### Tests
```powershell
cd ai\sign-agent
.venv\Scripts\python.exe -m pytest tests/ -v   # 15 passed
```

### Backpressure proof
Set `MOCK_DELAY_SECONDS=1.5` (≫ stride period). Output stays fresh (always the
latest window), intermediate windows are dropped (counted in worker logs), and
buffered frames never exceed the 144-frame cap.

---

## 5. Known gaps / deferred work

These are intentional skeleton boundaries, not bugs:

1. **No `sign-agent` service in `docker-compose.yml`.** Runs as a host venv today.
   The README documents the compose block to add (mirror `caption-agent`, profile `sign`,
   host LAN IP for ICE) when containerizing.
2. **Spring persistence endpoint does not exist yet.** `SignCallback` POSTs to
   `/internal/meetings/{code}/sign-translations`, but the backend has no handler,
   so persistence currently no-ops with a logged warning (best-effort by design —
   a backend outage never stalls the live path). Add the endpoint + table to enable §Phase 4.
3. **Both brains are mocked** — see §6 swap points.

---

## 6. Next slice — swap the two mocks

Both swap behind their existing interfaces; no transport/contract changes:

- **Model:** implement `ConformerTranslator(Translator)` in `translator.py` loading
  the Isharah-1000 Conformer (`epoch_0677.pt`, `input_dim=172`, CTC greedy decode →
  gloss → Arabic), add `torch` to `requirements-model.txt`, set `SIGN_BACKEND=model`.
  `build_translator()` already raises `NotImplementedError` on the `"model"` branch as the slot.
- **Extraction:** replace `_buildMockFrame()` in `useSignKeypointPublisher.ts` with real
  MediaPipe Holistic (JS/WASM) at 24 FPS + body-centric normalisation matching
  `normalise_sequence()` in `ai/demo/realtime_conformer/test_video_inference.py`.

---

## 7. Feature contract reference

From `ai/demo/realtime_conformer/test_video_inference.py`:

| Parameter | Value | Source |
|---|---|---|
| `FEATURE_DIM` | **172** | 86 keypoints × (x, y) |
| `TARGET_FPS` | **24** | `TARGET_FPS = 24` |
| `WINDOW_FRAMES` | **120** | 5.0 s × 24 fps |
| `STRIDE_FRAMES` | **2** | 0.1 s × 24 fps |
| Layout | right_hand(0–20) + left_hand(21–41) + lips(42–60) + pose(61–85) | `extract_86_keypoints()` |
| Normalisation | body-centric: subtract shoulder mid, divide by shoulder width | `normalise_sequence()` |
| Value range | ≈ `[-2, 2]`, zero-padded when block absent | |
| Model input | `(1, T, 172)` | `run_inference_on_chunk()` |
| Checkpoint | `epoch_0677.pt` | `DEFAULT_CHECKPOINT` |