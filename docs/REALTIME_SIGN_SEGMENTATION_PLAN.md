# Real-Time Sign — SPACE-Key Segmentation (implementation plan)

**Status:** 📋 Plan only — not yet implemented.
**Scope:** *manual* (SPACE-key) push-to-segment **only**. Auto motion-VAD is a
future trigger and is explicitly out of scope here (but the design leaves a clean
seam for it — see §9).

> Companion to [`REALTIME_SIGN_MODEL.md`](./REALTIME_SIGN_MODEL.md) (real model,
> `KD-n` decisions) and [`REALTIME_SIGN_SKELETON.md`](./REALTIME_SIGN_SKELETON.md)
> (transport / windowing plumbing). This plan adds a second **segmentation mode**
> next to the existing continuous sliding window; it does not replace it.

---

## 1. Why

The continuous path (`KeypointBuffer.ready_window()`, 5 s window / 0.1 s stride) runs
the CTC Conformer on **arbitrary windows that cut across sign boundaries**, which is
out-of-distribution for a model trained on segmented clips (see `REALTIME_SIGN_MODEL.md`
§2 **KD-5**). It then spends all of **KD-4** (blank gate + 3-window stability debounce)
fighting the ~98 %-overlap duplicate stream that windowing produces.

**Segment-then-infer** sidesteps all of that: the signer marks an utterance, the server
runs **one** inference over exactly those frames, and emits **one final** result. This:

- feeds the model a complete utterance → in-distribution → **higher accuracy**;
- removes the debounce/finalization latency (KD-4) for the manual path;
- yields a **complete gloss sequence**, which is what the Gloss→Text model needs to
  produce real Arabic (unblocks streaming text instead of raw glosses — KD-3 / §6.2 of
  the model doc).

SPACE-key is chosen as the **first** trigger because it is deterministic, zero
false-positives, needs no extra model, and is the cheapest way to validate that
segmentation beats the sliding window. The known UX cost (the signer's hands are busy)
is acceptable for a **dev / demo / validation** mode; the shipping trigger will be
motion-VAD reusing the same server machinery (§9).

---

## 2. Design decisions

| # | Decision | Rationale |
|---|---|---|
| **SD-1** | **`useMediaPipeHolistic.ts` is unchanged; the publisher IS modified for manual mode.** Reuse `assembleIsharah()` and the wire format; replace the continuous-mode frame-*selection* logic. | The MediaPipe hook only fills `frameQueueRef` — mode-agnostic, no change. But the publisher's **zeros-on-camera-off**, **`LAST_FRAME` padding**, and **fixed `FRAMES_PER_BATCH=2` + drop-when->4** are continuous-mode artifacts that *corrupt a segment* (inject blanks / fabricate duplicate frames). See §5 Phase 4.0 for the corrected frame policy. |
| **SD-2** | **Boundaries travel on a NEW reliable topic** `sign-segment` (JSON), **not** in the lossy keypoint batch header. | A dropped `end` marker would strand an utterance forever. Boundaries must be reliable; keypoints stay lossy. |
| **SD-3** | **Server gates accumulation by segment state.** Frames pushed while no segment is open are ignored (manual mode only). | Belt-and-suspenders with the client only emitting while recording (Phase 4.0): guarantees no out-of-segment frame can leak into an utterance even if a stray batch arrives. |
| **SD-8** | **Manual segments carry each real frame once (variable `N`); resampling to 24 fps moves server-side** into `take_segment()`, mirroring the demo's `resample_to_24fps`. | The continuous publisher fakes a steady cadence by padding/dropping. A segment must be the *real* captured sequence; fps normalisation belongs once, server-side, on the whole utterance. |
| **SD-4** | **Everything behind `SIGN_SEGMENTATION = continuous \| manual`, default `continuous`.** Frontend mirrors with `VITE_SIGN_SEGMENTATION`. | Zero behaviour change unless explicitly opted in. Allows A/B against the continuous baseline. |
| **SD-5** | **SPACE = toggle** (press to start, press again to stop), active **only while `isSigningActive`**. | Toggle frees both hands during signing (matches `ai/demo/realtime_conformer/realtime_demo_space_trigger.py`); gating on the session toggle prevents stray segments when the feature is off. |
| **SD-6** | **Segment inference bypasses KD-4 debounce** via a `is_segment=True` path on the translator; one window → one `is_final=True` result. | A full utterance needs no cross-window stability voting; we want it to finalize, persist, and run gloss→text immediately. |
| **SD-7** | **Reuse `signing-ctrl` semantics for captions-open**, unchanged. Segment markers are a *separate* concern. | The existing `captionsOpen` fan-out (agent.py `_caption_watchers`) already makes everyone a watcher when signing starts; segmentation rides on top. |

---

## 3. Wire-contract additions (frozen-constant discipline)

`ai/sign-agent/constants.py` documents topics as a FROZEN contract that **both** sides
must define identically. We add **one topic** and **two actions**:

```
SIGN_SEGMENT_TOPIC = "sign-segment"   # client → agent, RELIABLE, JSON
```

Payload (client → agent):
```json
{ "action": "start" | "end", "signerIdentity": "<userId>", "seq": <int> }
```
- `action` — opens or closes the current utterance for that signer.
- `signerIdentity` — informational; the authoritative identity is the LiveKit
  `data.participant.identity` on the agent side.
- `seq` — monotonic counter for debugging/log correlation (not required for correctness).

No change to the existing `sign-keypoints` (lossy binary) or `sign-text` (reliable JSON)
contracts. `BATCH_HEADER_SIZE` and the Float32 layout are untouched.

---

## 4. End-to-end flow (manual mode)

```
SIGNER browser                                  sign-agent (SIGN_SEGMENTATION=manual)
──────────────                                  ─────────────────────────────────────
[signing button ON] → isSigningActive=true
  publisher streams keypoints continuously ───► (frames arrive but are IGNORED:
  (SD-1, unchanged)                                no segment open → push() no-ops)

SPACE ↓ (toggle on)
  publish {action:"start"} ──reliable──────────► buffer.mark_segment_start()
                                                   (clear buffer, _segment_open=True)
  …keypoints now accumulate……………………………………………►  push() appends frames

SPACE ↓ (toggle off)
  publish {action:"end"} ──reliable────────────► buffer.mark_segment_end()
                                                   set new_batch_event
                                                 worker: take_segment() → (T,172) or None
                                                   if T ≥ MIN_SEGMENT_FRAMES:
                                                     translate(window, is_segment=True)
                                                       Conformer → CTC → gloss (no debounce)
                                                       is_final=True → gloss→text (KD-3)
   ◄── "sign-text" {final:true} ────────────────   forward to captionsOpen watchers
   useLiveCaptions → "Name [ArSL]"                  callback.enqueue → Spring POST
```

---

## 5. Phase-by-phase steps (verified against merged code)

Line numbers are from the current branch (`rt-sign-language-agent` @ merge `1aeb801`).

### Phase 1 — Server wire contract & config

**1.1 `ai/sign-agent/constants.py`** — add, in the Topics block (after line 10):
```python
SIGN_SEGMENT_TOPIC = "sign-segment"   # client → agent (reliable JSON, utterance boundaries)
```
Add a small segmentation block near the temporal params (after line 68):
```python
# ── Manual (SPACE-key) segmentation ──────────────────────────────────────────
SEGMENT_ACTION_START = "start"
SEGMENT_ACTION_END   = "end"
MIN_SEGMENT_FRAMES   = 4          # skip inference on shorter utterances (matches demo n<4)
MAX_SEGMENT_SECONDS  = 20.0       # hard cap on one accumulated utterance (drop-oldest beyond)
```

**1.2 `ai/sign-agent/config.py`** — extend the `Config` dataclass (fields after
`mock_delay_seconds`, ~line 30) and `from_env` (after line 81):
```python
# dataclass fields
sign_segmentation: str            # "continuous" | "manual"
sign_max_segment_seconds: float   # cap on one manual utterance

# from_env
sign_segmentation=os.getenv("SIGN_SEGMENTATION", "continuous"),
sign_max_segment_seconds=float(os.getenv("SIGN_MAX_SEGMENT_SECONDS", str(MAX_SEGMENT_SECONDS))),
```
Add a derived property next to `max_buffer_frames` (line 44):
```python
@property
def max_segment_frames(self) -> int:
    return int(self.assumed_fps * self.sign_max_segment_seconds)
```
Import `MAX_SEGMENT_SECONDS` in the existing `from constants import (...)` (line 15).

### Phase 2 — Server buffering (segment mode)

**2.1 `ai/sign-agent/keypoint_buffer.py`** — add segment state + methods; leave
`ready_window()` (lines 76–95) **untouched** so continuous mode is unaffected.

- In `__init__` (after line 42): `self._segment_open = False`,
  `self._segment_closed = False`, `self._max_segment_frames = config.max_segment_frames`.
- `mark_segment_start()`: `self._buf.clear()`, `self._new_since_emit = 0`,
  `_segment_open = True`, `_segment_closed = False`. (Idempotent: a second `start`
  resets — documented.)
- `mark_segment_end()`: `_segment_closed = True`, `_segment_open = False`.
- Modify `push()` (lines 46–74) to **early-return when in manual mode and no segment is
  open**. Cleanest: gate on a new `self._manual` flag set from `config.sign_segmentation
  == "manual"`; in manual mode, `if not self._segment_open: return`. Keep the cap logic
  but cap at `_max_segment_frames` in manual mode (vs `_max_frames` in continuous).
- `take_segment() -> np.ndarray | None`: if `_segment_closed` and
  `len(self._buf) >= 1`, `window = np.stack(list(self._buf)).astype(np.float32)`, clear
  buffer + flags, return `window`; else `None`. (The `< MIN_SEGMENT_FRAMES` guard lives
  in the worker so it can log a skip.)

> Frozen-contract note: continuous-mode callers (`ready_window`) and the existing
> 15 buffer tests must keep passing — the manual branch is purely additive.

### Phase 3 — Server inference path

**3.1 `ai/sign-agent/translator.py`** — add an `is_segment` opt-in that bypasses KD-4:
- `Translator` Protocol `translate` (line 39): `def translate(self, window, is_segment: bool = False) -> SignResult: ...`
- `MockTranslator.translate` (line 76): accept `is_segment=False`, ignore it (already
  returns `is_final=True`).
- `ConformerTranslator.translate` (lines 179–210): accept `is_segment=False`. When
  `is_segment` is `True`, **skip the stability debounce** (lines 190–198) and the
  interim returns: run Conformer→CTC, and if a non-empty gloss remains after the blank
  gate, go straight to the **finalize** block (gloss→text KD-3, lines 200–208) and
  return `SignResult(text=gloss, is_final=True)`. Empty/all-blank → `text=""`,
  `is_final=False` (worker drops it).

**3.2 `ai/sign-agent/agent.py`** —
- **Handle the new topic.** In `on_data_received` (lines 259–280), *before* the
  `if topic != KEYPOINT_TOPIC: return` filter (line 267), add a branch:
  ```python
  if topic == SIGN_SEGMENT_TOPIC:
      if participant is None: return
      buf, ev = _get_or_create_signer(participant.identity)
      msg = json.loads(bytes(data.data))                # reliable JSON
      if msg.get("action") == SEGMENT_ACTION_START:
          buf.mark_segment_start()
      elif msg.get("action") == SEGMENT_ACTION_END:
          buf.mark_segment_end(); ev.set()
      return
  ```
  Import `SIGN_SEGMENT_TOPIC, SEGMENT_ACTION_START, SEGMENT_ACTION_END` (line 18 block).
- **Branch the worker by mode.** Pass `CONFIG.sign_segmentation` into `_signer_worker`
  (lines 146–209). In the loop (after `new_batch_event.clear()`, line 171):
  - **continuous** (default): unchanged — `window = buffer.ready_window()`.
  - **manual**: `window = buffer.take_segment()`; on a non-None window shorter than
    `MIN_SEGMENT_FRAMES`, log + skip; otherwise call
    `translator.translate(window, is_segment=True)` (force the segment path).
  The single-in-flight guard, `asyncio.to_thread`, fan-out and `callback.enqueue`
  (lines 190–205) stay as-is.

> No change to `_prewarm`, provisioning, `WorkerOptions`, or `WorkerPermissions`.

### Phase 4 — Client SPACE control

**4.0 `frontend/ishara-front/src/pages/MeetingRoom/hooks/useSignKeypointPublisher.ts`** —
make the publisher mode-aware. **Keep** `assembleIsharah()` (lines 22–99) and the batch
packing (lines 179–188) verbatim. **Branch the frame-selection policy** by mode (a `mode`
arg, or split a thin `useSignSegmentPublisher` sharing those two helpers):

- **continuous** (default): the existing 100 ms loop is untouched — zeros-on-camera-off
  (L138–147), `LAST_FRAME` fallback (L161–167), fixed `FRAMES_PER_BATCH=2` and the
  `queue.length > 4` drop (L129–132) all stay; they keep the server's sliding window fed.
- **manual**: emit **only while `isSegmentRecording`** (not the whole `active` session).
  Each tick, **drain every real frame** in `frameQueueRef`, `assembleIsharah` each, and
  send one batch with `frameCount = N` (variable — `_decode_keypoint_batch` already reads
  arbitrary `N`). **Remove for this path:** the zeros-on-camera-off injection, the
  `LAST_FRAME`/empty-queue fallback (empty → send nothing), and the `>4` drop (the cap
  moves server-side to `max_segment_frames`). If the camera drops mid-segment, end the
  segment rather than padding with zeros.

> Net: continuous mode is byte-for-byte the same; manual mode reuses the per-frame
> transform + wire format but feeds the **real** captured sequence, once each.

**4.1 NEW `frontend/ishara-front/src/pages/MeetingRoom/hooks/useSignSegmentControl.ts`**
A hook `useSignSegmentControl(active: boolean)` (where `active === isSigningActive`):
- Reads `useRoomContext()` like the publisher/`useLiveCaptions`.
- Binds a `keydown` listener on `window` **only while `active`**.
- On `event.code === "Space"`:
  - **Focus guard** — ignore when typing: bail if `document.activeElement` is an
    `INPUT` / `TEXTAREA` / `[contenteditable]` (the meeting has a chat input).
  - Ignore auto-repeat (`event.repeat`), and `event.preventDefault()` to stop page scroll.
  - Toggle an internal `recordingRef`; publish reliable JSON on `SIGN_SEGMENT_TOPIC`:
    `{action: "start"|"end", signerIdentity: localParticipant.identity, seq}` via
    `room.localParticipant.publishData(bytes, { reliable: true, topic: SIGN_SEGMENT_TOPIC })`.
  - Expose `isSegmentRecording` (state) for UI feedback.
- On unmount / `active` flip to false: if a segment is open, publish `end` (don't strand
  an utterance) and reset.
- Define `SIGN_SEGMENT_TOPIC = "sign-segment"` here (mirrors `constants.py`, same pattern
  as the publisher's local `KEYPOINT_TOPIC`).
- Gate the whole hook behind `import.meta.env.VITE_SIGN_SEGMENTATION === "manual"` so it
  is inert unless opted in (SD-4).

**4.2 `frontend/ishara-front/src/pages/MeetingRoom/MeetingRoom.tsx`** —
- Mount the hook next to the publisher (after line 472):
  ```ts
  const { isSegmentRecording } = useSignSegmentControl(isSigningActive);
  ```
- In `toggleSigning` (lines 950–962): when turning signing **off** while a segment is
  open, the hook's `active`→false effect already emits `end`; no extra code needed beyond
  passing the updated `isSigningActive`. (Verify the cleanup ordering in review.)
- **Optional** UI: thread `isSegmentRecording` to `MeetingControlBar` (props already
  passed at lines 1247–1249) to pulse the sign button while recording. Cosmetic; can ship
  in a follow-up.

### Phase 5 — Config surface & docs

**5.1 `.env.example`** (repo root) — add under the sign section:
```
# Manual SPACE-key segmentation (dev/validation). Set BOTH to "manual" together.
SIGN_SEGMENTATION=continuous
# SIGN_MAX_SEGMENT_SECONDS=20
```
Frontend `.env` (Vite): `VITE_SIGN_SEGMENTATION=continuous` (set `manual` to enable).

**5.2 Update `docs/REALTIME_SIGN_MODEL.md`** §6 "Known gaps": note that a manual
segmentation mode now exists as an alternative to the continuous decode, and that it is
the path intended to unblock streamed natural text (§6.2 there).

---

## 6. Edge cases & handling

| Case | Handling |
|---|---|
| `end` arrives before the last lossy keypoint batches | Acceptable for v1: a few dropped tail frames are negligible over a multi-second utterance. **Optional hardening:** brief grace (≈1 stride) before `take_segment`, or carry `lastSeq` in the `end` payload and wait for it. |
| `start` while a segment is already open | `mark_segment_start()` resets the buffer (last-writer-wins). Documented as idempotent. |
| `end` with no prior `start` | `take_segment()` returns `None` → worker no-ops. |
| Utterance shorter than `MIN_SEGMENT_FRAMES` | Worker logs and skips inference (mirrors the demo's `n < 4`). |
| Utterance longer than `MAX_SEGMENT_SECONDS` | `push()` drops oldest frames beyond `max_segment_frames` with a debug log (same pattern as the existing overflow cap). |
| Camera muted/off mid-segment | Publisher already emits zero-frames when the camera is off; they accumulate harmlessly. Signer normally wouldn't record with camera off. |
| Signing toggled off mid-segment | Hook emits `end` on `active`→false so the open segment is closed/inferred (no strand). |
| Participant disconnects mid-segment | Existing `_teardown_signer` (agent.py lines 248–257) clears buffer + cancels worker. |
| SPACE pressed while typing in chat | Focus guard ignores it (Phase 4.1). |
| Server `manual` but client `continuous` (flag mismatch) | No segment messages are sent → server's manual worker sees no `take_segment` → silent no-output. **Documented:** both flags must be set together. |

---

## 7. Testing & verification

**Unit (server, no GPU/network)** — extend `ai/sign-agent/tests/test_keypoint_buffer.py`:
- Update the `Config` fixture to include `sign_segmentation` + `sign_max_segment_seconds`
  (frozen dataclass → all fields required; the existing 15 tests construct it).
- New cases: `push` ignored when no segment open (manual); `mark_start → push×k →
  mark_end → take_segment()` returns `(k, 172)` then `None`; second `take_segment` is
  `None`; overflow drops oldest at `max_segment_frames`; `start` resets an open segment.
- Confirm continuous-mode tests still pass unchanged.
- Run: `.venv\Scripts\python.exe -m pytest tests/ -q`.

**Manual E2E** (the real value of this mode):
1. Server: `SIGN_BACKEND=model SIGN_SEGMENTATION=manual .venv\Scripts\python.exe agent.py dev`.
2. Frontend: `VITE_SIGN_SEGMENTATION=manual`, join a meeting, toggle signing on.
3. Press SPACE, sign one phrase, press SPACE. Expect **exactly one** `[ArSL]` caption
   line and one `sign full-pipeline: gloss=… → text=…` server log per utterance.
4. Compare against the continuous baseline (no flags) — manual should show no duplicate
   lines and cleaner glosses.

**Acceptance:** one final caption per SPACE-delimited utterance; no interim duplicate
lines; gloss→text logged per utterance; continuous mode byte-for-byte unchanged when the
flags are unset; all buffer unit tests green.

---

## 8. File-change summary

| File | Change | New? |
|---|---|---|
| `ai/sign-agent/constants.py` | `SIGN_SEGMENT_TOPIC`, segment actions, `MIN_SEGMENT_FRAMES`, `MAX_SEGMENT_SECONDS` | edit |
| `ai/sign-agent/config.py` | `sign_segmentation`, `sign_max_segment_seconds`, `max_segment_frames` prop | edit |
| `ai/sign-agent/keypoint_buffer.py` | `mark_segment_start/end`, `take_segment`, manual-gated `push` | edit |
| `ai/sign-agent/translator.py` | `is_segment` param on `translate` (Protocol + both impls) | edit |
| `ai/sign-agent/agent.py` | handle `sign-segment` topic; branch worker by mode | edit |
| `ai/sign-agent/tests/test_keypoint_buffer.py` | fixture fields + manual-mode tests | edit |
| `frontend/.../hooks/useSignSegmentControl.ts` | SPACE toggle → reliable `sign-segment` | **new** |
| `frontend/.../MeetingRoom.tsx` | mount hook; optional recording indicator | edit |
| `frontend/.../hooks/useSignKeypointPublisher.ts` | mode-aware: keep `assembleIsharah` + packing; manual path sends real frames only (no zeros / `LAST_FRAME` / fixed-2) | edit |
| `.env.example` (+ frontend `.env`) | `SIGN_SEGMENTATION`, `VITE_SIGN_SEGMENTATION` | edit |
| `docs/REALTIME_SIGN_MODEL.md` | cross-reference the new mode | edit |
| **`useMediaPipeHolistic.ts`** | **UNCHANGED** (only fills `frameQueueRef`; mode-agnostic) | — |

---

## 9. Out of scope (deliberately deferred)

- **Motion-VAD auto-trigger.** The shipping hands-free trigger. It reuses the entire
  server machinery from this plan (`mark_segment_start/end` + `take_segment` +
  `is_segment` inference); only the *boundary source* differs (keypoint motion energy
  instead of SPACE). This plan's value is making that source pluggable.
- **Streaming natural Arabic text** instead of glosses (KD-3 follow-up). Segments make
  this feasible (complete gloss sequence) but it is a separate increment.
- **On-screen / foot-pedal triggers.** Same control message; different input device.
- **Per-utterance UI polish** beyond an optional recording pulse.
</content>
</invoke>
