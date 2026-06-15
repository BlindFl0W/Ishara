# Live Captions — Approved Design (server-side LiveKit Agent)

> **Status:** Approved 2026-06-14. This consolidated design **supersedes** the earlier
> listener-side draft (previous content of this file) and the speaker-side+translation draft in
> [`PLAN.md`](./PLAN.md).

## Context

Meeting participants need **live captions** of meeting audio, shown in the captions panel with
low latency and attributed to the speaker. The captions models were brought over from the AI
branch — `ai/models/En-Real-time-Caption-v3/` (faster-whisper English) and
`ai/models/real time captioning/EgypTalk ASR/` (NeMo Egyptian Arabic; the AI team confirms it
runs acceptably **on CPU**) — so we implement the feature with **real models on CPU by default**.

- **Capture/delivery:** a **server-side LiveKit Agent** taps each speaker's audio track in the
  SFU, runs ASR **once per speaker**, and publishes captions to the room over LiveKit's native
  transcription stream (correct attribution, clean unmixed audio, scales with speakers).
- **Two language fields, both required at registration:**
  - **`spokenLanguageCode` (NEW, non-null)** — the language a participant *speaks*. Selects the
    ASR model for that speaker's audio. Options are limited to the **model-backed** languages
    (**EN, EGY**). Because it's required, the agent never needs language auto-detection.
  - **`captionLanguageCode` (existing, now required)** — the language a participant wants to
    *read*. Used only as the **Phase-2 translation target**; ignored for v1 rendering.
  - All three preferences (**sign, spoken, caption**) are editable in the **green room** before
    joining. Since `captionLanguageCode` is always set, the caption toggle no longer checks it.
- **Language scope (v1):** **transcription only** — every speaker is captioned in *their* spoken
  language, shown to everyone (optionally tagged e.g. "(EN)"). A pluggable `Translator` seam is
  built now; **cross-language translation is Phase 2** (cheap cloud-API adapter, runs only on
  *final* utterances).
- **Compute / models:** **two models only** — faster-whisper `base.en` for **EN** and NeMo for
  **EGY** (no multilingual Whisper); both CPU-viable and the default backend. `ASR_BACKEND=mock`
  is a **dev/CI toggle** that swaps only the transcription step for placeholder text.

### Terminology
- **Utterance:** one continuous stretch of speech between pauses; VAD marks the boundaries.
- **Interim vs final:** interim = provisional text a *streaming* recognizer revises mid-speech;
  final = locked text once the utterance ends. The brought-in models are **chunked/batch**, so
  **v1 produces finalized lines at a ~2–3s cadence** — no interim streaming, no interim/final
  split. (True interims are a later upgrade needing a streaming model.)
- **The mocked part is only the `Transcriber`** (audio chunk → text). In mock mode the agent
  still really joins LiveKit, subscribes to real tracks, runs VAD, forwards segments, and
  persists — only the text is fake.
- **Secrets (only two):** `LIVEKIT_API_KEY`/`LIVEKIT_API_SECRET` already exist (backend reuses
  them; the agent reuses them to authenticate as a worker). `WORKER_SECRET`/`X-Worker-Secret` is
  the one new value — service-to-service auth so Spring trusts the agent's persistence callback;
  only needed because persistence is kept.

### Cross-language behavior in v1
An Arabic-reading listener with an English speaker in the room will see **English** captions in
v1 — captions are always in the *speaker's* spoken language (no translation yet). Their Arabic
`captionLanguageCode` only takes effect in Phase 2, which translates that line to Arabic.

---

## Architecture & flow

```
LiveKit SFU (existing media)                Spring backend (existing STOMP + room metadata)
   speaker mic tracks                              caption demand state + ~3s grace period
        │  (agent subscribes per-speaker)                 │ sets room.metadata.captionsActive
        ▼                                                 ▼
  Caption Agent (new, Python, livekit-agents)  ◄── reads captionsActive + spokenLanguageCode
   • VAD endpoint per track (~2-3s / silence)        (from each participant's LiveKit metadata)
   • route model by speaker spokenLanguageCode (EN -> whisper-en | EGY -> nemo-egy | mock)
   • Transcriber.transcribe(chunk) -> text   • Translator seam (passthrough in v1)
        │
        ├── STTSegmentsForwarder ──► LiveKit `lk.transcription` (attributed to speaker)
        │                                  │
        │                                  ▼  useTranscriptions() in @livekit/components-react
        │                          captions panel render (per-user toggle, render-only)
        │
        └── POST /internal/meetings/{code}/captions (X-Worker-Secret, batched finals)
                                   │
                                   ▼  CaptionService inserts one row per finalized utterance
```

Display path (agent → LiveKit transcription → client) is **decoupled** from persistence (agent →
Spring callback); Spring is not on the caption latency path. Seeing captions stays a **private
per-user toggle** — captions are *generated/attributed* centrally, but each client chooses
whether to render its panel.

---

## Components (phased)

### Phase 1 — Language fields (data + registration + green room + metadata)
- **User model:** add non-null `spokenLanguageCode` and make `captionLanguageCode` non-null,
  both referencing a **CAPTION-type** language. `spokenLanguageCode` is restricted to the
  **model-backed** languages (**EN, EGY**). Backfill existing rows for both via migration
  (default = app primary language).
- **Registration:** force selecting **spoken + caption** languages in the register DTO/endpoint
  + UI; validate codes exist, are CAPTION-type, and (for spoken) are model-backed. Sign language
  stays optional.
- **Green room:** make **all three** (sign, spoken, caption) editable in the pre-join preview
  (reuse the `MeetingLanguageSettingsModal` / `LanguageSettings.tsx` pattern + `LanguageContext`).
  Changes update LiveKit metadata (and persist when "remember" is checked).
- **LiveKit metadata:** include `spokenLanguageCode` (alongside the existing
  `captionLanguageCode`/`signLanguageCode`) in participant metadata (`ParticipantLanguageMetadata`
  + `parseParticipantMetadata` + `ParticipantTokenFactory`/`LiveKitService`) so the agent can
  route models.

### Phase 1 — Caption Agent (new Python service, real models default)
New dir `ai/caption-agent/` (`livekit-agents` worker, `agentName="captioner"`). Adapt model code
from the brought-in models rather than rewriting (`.../EgypTalk ASR/model/loader.py`,
`SpeechRecognition.py`; `En-Real-time-Caption-v3/`).
- **`agent.py`** — on job (auto-dispatched to a room): connect, subscribe to each `Microphone`
  track, run per-track VAD endpointing (Silero VAD plugin or energy VAD from `audio/vad.py`),
  buffer utterances (~2-3s or until silence), and transcribe only while
  `room.metadata.captionsActive` is true. Forward results with **`STTSegmentsForwarder`**
  (participant = the speaker) for native attribution; hand finals to the callback batcher.
- **`transcriber.py`** — `Transcriber.transcribe(chunk, spokenLang) -> str`, routed by the
  speaker's `spokenLanguageCode` (only two models, no multilingual fallback):
  - `WhisperTranscriber` (**`EN`**) — faster-whisper `base.en`.
  - `NemoTranscriber` (**`EGY`**, CPU-OK per AI team) — NeMo
    `ASRModel.restore_from(hf_hub_download("NAMAA-Space/EgypTalk-ASR-v2", "asr-egyptian-nemo-v2.0.nemo"))`,
    temp-WAV per chunk.
  - `MockTranscriber` (`ASR_BACKEND=mock`) — placeholder text; still logs the routing branch.
- **`translator.py`** — `Translator` interface, `PassthroughTranslator` in v1 (Phase-2 seam).
- **`callback.py`** — batch finalized utterances and `POST` to Spring with `X-Worker-Secret`.
- **`config.py`** — `LIVEKIT_URL`/`LIVEKIT_API_KEY`/`LIVEKIT_API_SECRET` (reuse backend's),
  `ASR_BACKEND` (default `model`), model ids, `SPRING_URL`, `WORKER_SECRET`, `SAMPLE_RATE=16000`.
- **`requirements.txt`** — `livekit-agents`, `livekit-plugins-silero`, `faster-whisper`,
  `nemo_toolkit[asr]`, `torch`, `soundfile`, `numpy`, `httpx`.
- Add a `caption-agent` service to `docker-compose.yml` (LiveKit creds, `ASR_BACKEND`,
  `SPRING_URL`, `WORKER_SECRET`) on `backend-network`; add new vars to root `.env.example`.
  - **Done (mock slice):** the `caption-agent` service exists, built from
    `ai/caption-agent/Dockerfile`, opt-in via the `captions` compose profile, on
    `backend-network`. Media works under Docker Desktop by advertising the **host LAN IP** as
    LiveKit's `--node-ip` (env `LIVEKIT_NODE_IP`) — a containerized libwebrtc client can't use
    the default `127.0.0.1` loopback candidate. The agent joins **hidden**
    (`WorkerPermissions(hidden=True)`) so it has no tile and isn't counted. Verified headlessly
    (client connects media, agent captions, agent not in roster).
    See `docs/superpowers/specs/2026-06-15-containerize-caption-agent-design.md`.

### Phase 1 — Demand signaling + `captionsActive` gate (Spring)
Reuses the **existing room-metadata mechanism** (`LiveKitService.updateRoomMetadata`, frontend
`RoomMetadata` watcher) — avoids depending on the Java LiveKit dispatch API.
- Per-meeting caption-subscriber set; STOMP `/app/meeting/{code}/captions/{subscribe,unsubscribe}`,
  idempotent and reconnect-safe (mirror `MeetingSignalingController`/`MeetingEventPublisher`).
- On 0→1 set `captionsActive=true`; on 1→0 clear after **~3s grace** (cancel if a new subscriber
  arrives) to prevent flicker. Add `captionsActive?: boolean` to the backend room-metadata model
  and the frontend `RoomMetadata` type (`utils/livekitMetadata.ts`).

### Phase 1 — Persistence (per-utterance rows)
Drop the old `CaptionSegment.start/end` floats (subtitle-style offsets for the old batch/file
pipeline — irrelevant here). Use **per-utterance rows**:
- Reshape `Caption` (or add `CaptionUtterance`) to `{ id, meeting, speaker(User),
  spokenLanguage(Language), text, spokenAt }`; one row per finalized utterance. Drop the JSONB
  segment list.
- `dto/caption/CaptionCallbackRequest` = `{ Long speakerUserId, String spokenLanguageCode,
  String text, Instant spokenAt }` (or a small batch list).
- `controller/CaptionCallbackController` — `POST /internal/meetings/{code}/captions`, 401 unless
  `@RequestHeader("X-Worker-Secret")` matches config; delegate to `CaptionService.record(...)`.
- `SecurityConfig`: `.requestMatchers("/internal/**").permitAll()` (secret-guarded in controller).
- `application.yml` `worker.secret: ${WORKER_SECRET}` + `.env.example` + compose `backend` env.
- (Persistence is separable — the live panel works without it; ship display first if needed.)

### Phase 1 — Frontend render (React) — render-only
- Repurpose `MeetingRoom/hooks/useLiveCaptions.ts` to: (a) send STOMP caption subscribe/
  unsubscribe on `isCaptionsOpen` (re-subscribe on reconnect), and (b) collect segments from
  **`RoomEvent.TranscriptionReceived`** (livekit-client), mapping each to a `LiveCaptionSegment`
  with speaker name from the segment's participant identity (reuse `getTileInfo`). **No audio
  capture / PCM / AudioContext.**
  - **Channel note (verified 2026-06-15):** the agent's `publish_transcription` is delivered on
    the legacy `RoomEvent.TranscriptionReceived` event, **not** the `lk.transcription` text
    stream that `useTranscriptions()` reads (server v1.12.0 does not bridge them). Using
    `useTranscriptions()` here renders nothing; we listen to the room event directly, which also
    carries correct speaker attribution (`participant.identity`).
- `MeetingStage.tsx`: add `captions?: LiveCaptionSegment[]`; replace the static placeholder with
  a bounded rolling list (append finalized lines; optional source-language tag); keep the
  empty-state when `captions.length === 0`.
- `types/meeting.types.ts`: add `LiveCaptionSegment { text; speakerIdentity; speakerName;
  spokenLanguageCode; spokenAt }`.
- **Simplify the caption toggle:** `captionLanguageCode` is always set (forced at registration),
  so remove the null-check in `toggleCaptions` — it just opens the panel.

### Phase 2 — Translation (seam built in v1)
Enable a cloud-API adapter in `translator.py`: on each **final** utterance, translate once per
unique active **`captionLanguageCode`** target, passthrough when source == target; deliver
per-listener (publish translated variants tagged by target and filter client-side, or per-user
STOMP queue — decided then). No Phase-1 contract change.

---

## Expected cases covered
- **Nobody wants captions** → `captionsActive=false` → agent subscribes but runs no ASR.
- **First enable / last disable** → metadata flips on / off after grace; no flicker on
  leave-then-rejoin within the grace window.
- **Multiple listeners** → single agent; all caption-on clients render the same attributed lines.
- **Simultaneous speakers** → each track transcribed independently and attributed correctly.
- **Speaker mutes** → no frames → VAD yields nothing → no captions for them.
- **Every speaker has a model-backed language** (non-null `spokenLanguageCode` ∈ {EN, EGY}) →
  deterministic routing: `EN`→whisper-en, `EGY`→NeMo. No auto-detect, no multilingual fallback.
- **Arabic reader + English speaker (v1)** → sees English captions (speaker's language); Arabic
  only after Phase-2 translation.
- **Reconnect (STOMP/LiveKit)** → re-subscribe if still enabled; transcriptions resume.
- **Meeting ends** → agent leaves with the room.
- **Persistence** → one row per finalized utterance; wrong/missing worker secret → 401.

---

## Key files
- New: `ai/caption-agent/{agent.py,transcriber.py,translator.py,callback.py,config.py,requirements.txt}`
- Adapt from: `ai/models/real time captioning/EgypTalk ASR/` (NeMo), `ai/models/En-Real-time-Caption-v3/`
  (faster-whisper), `.../audio/vad.py`
- Backend: `model/User.java` (+migration), registration DTO/controller, `model/Caption.java`
  (reshape) or new `CaptionUtterance`, `repository/CaptionRepository.java`,
  `dto/caption/CaptionCallbackRequest.java`, new `controller/CaptionCallbackController.java` +
  `service/CaptionService.java`, caption demand in `service/meeting/`, `LiveKitService`
  (metadata + `spokenLanguageCode`), `ParticipantTokenFactory`, `config/SecurityConfig.java`,
  `application.yml`, `data.sql`
- Frontend: registration page (spoken + caption selectors), green-room/preview language UI (all
  three editable), `pages/MeetingRoom/hooks/useLiveCaptions.ts`,
  `components/MeetingStage/MeetingStage.tsx` (+`.module.css`), `types/meeting.types.ts`,
  `utils/livekitMetadata.ts`, `contexts/LanguageContext.tsx` (reuse), `MeetingRoom.tsx`
  (`toggleCaptions`)
- Infra: `docker-compose.yml`, `.env.example`

---

## Verification (end-to-end)
1. **Language fields:** registration forces spoken + caption; all three (sign/spoken/caption)
   editable in the green room; confirm `spokenLanguageCode` appears in LiveKit metadata.
2. **Live captions (real model, CPU):** join with English + Egyptian speakers, enable captions →
   each speaker's words appear **attributed to them** in their own language within ~2-3s; a
   second caption-on user sees the same lines; last user disabling stops ASR after the grace
   period.
3. **Mock toggle:** `ASR_BACKEND=mock` runs the full pipeline with placeholder text and logs the
   routing branch.
4. **Persistence:** one row per finalized utterance with speaker + language; wrong
   `X-Worker-Secret` → 401; captions still render if the callback is briefly down.
5. **Edge cases:** two speakers at once → two attributed streams; mute → stops; STOMP reconnect →
   re-subscribe; the caption toggle opens the panel directly (no language check).
6. **Phase 2 (later):** English speaker → Arabic reader shows Arabic on finals; same-language
   passes through; only translator config changes.

## Open / migration items
- Backfill existing users' `spokenLanguageCode` and `captionLanguageCode` (default app language);
  both are now non-null and forced at registration.
- Confirm `livekit-agents` auto-dispatch on the self-hosted LiveKit version in
  `docker-compose.yml`; fall back to explicit HTTP dispatch if needed (the `captionsActive` gate
  is unaffected either way).
