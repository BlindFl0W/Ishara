# Plan: In-Meeting Live Captions (low latency)

## Context

Meeting participants need **live captions** of meeting audio, shown to each listener
privately and with very low latency. When a user enables captions, *all meeting audio
they hear* is transcribed into **their** chosen caption language and shown only to them.
Each user controls their own captions independently.

The existing async pipeline (RabbitMQ → MinIO → Celery → DB) is batch/file-based and too
slow for live captions, so this feature adds a **separate streaming path**: client →
**ASR WebSocket microservice** → caption reply to that client; persistence happens off the
latency path via an HTTP callback to Spring.

Two ASR models are intended long-term: **NeMo `NAMAA-Space/EgypTalk-ASR-v2`** for Egyptian
Arabic (`EGY`) and a **multilingual Whisper** for everything else. **The models are still in
development**, so this phase ships the *full pipeline* (capture → stream → service → reply →
render → persist) behind a **mock ASR backend** that returns placeholder transcriptions over
the real WebSocket contract — mirroring the existing `AIService` mock
(`backend/.../service/AIService.java`). Real models swap in later via a config flag, with no
contract change.

### Ground-truth corrections to the original draft (verified in this checkout)

These materially change the work — read before implementing:

- **Part A (rename `spokenlanguage`→`captionlanguage`, incl. enum) is ALREADY DONE** in
  commit `e033953`. `LanguageType` is `{ CAPTION, SIGN }`; backend + frontend already use
  `captionLanguageCode` / `getCaptionLanguages()` / `/api/languages/caption`. **No rename work
  remains.** (Only stray `spoken` strings left are in `docs/` and `temp_diff.txt`.)
- **Part B (new `EGY` language) is ALREADY DONE.** `data.sql` already inserts
  `('EGY','Egyptian Arabic','CAPTION')` and all caption rows are `'CAPTION'`. The model-routing
  rule (`EGY`→NeMo, else→Whisper) lives in the ASR service (Part C) and is the only B-related
  work left.
- **There are no PoCs to port in this clone.** No `origin` remote, no `real_time_caption`
  branch, no `ai/models/real time captioning/`, no `ai/production/callback.py`. The ASR service
  is built **fresh** (mock-first), not ported.
- **No worker-secret / internal-callback pattern exists.** No `X-Worker-Secret`,
  `WORKER_SECRET`, `internal/translations`, or `TranslationCallbackController` anywhere. The
  internal callback auth in Part E is **introduced new**, not mirrored.
- **Caption persistence scaffolding exists but is unused.** `model/Caption.java`,
  `dto/CaptionSegment.java` (`{start,end,text}` as `Double/Double/String`), and
  `repository/CaptionRepository.java` exist; the `dto/caption/*` request/response DTOs exist but
  are referenced by nothing. We reuse `Caption`, `CaptionSegment`, `CaptionRepository`.
- **Part F (prompt for caption language when null) is ALREADY DONE** and already uses the new
  name — `MeetingRoom.tsx` `toggleCaptions` (lines 642-648). Review only.

So the actual remaining work is **C (ASR service, mock), D (frontend capture/stream/render),
and E (persistence callback)**.

---

## Architecture & Flow

```
                 (per listening user, only while captions are ON)
Remote audio tracks ──► Web Audio mix ──► 16kHz mono PCM ──► client VAD/chunk (~2-3s)
   (LiveKit useTracks)                                                   │
                                                                         ▼  WebSocket (binary PCM)
                                                          ASR microservice (FastAPI, Python)
                                                          ASR_BACKEND=mock now:
                                                            route by captionLanguage
                                                            (EGY→NeMo / else→Whisper) — logged,
                                                            MockTranscriber returns placeholder
                                                                         │
                            ┌────────────────────────────────────────────┤
                            ▼ (WS reply, low latency)                     ▼ (async, off latency path)
              CaptionSegment {start,end,text}            POST /internal/meetings/{code}/captions
              → private captions panel (this user only)   (X-Worker-Secret) → upsert Caption row
```

Display path (ASR WS → client) is **decoupled** from persistence path (ASR service → Spring
callback). Spring is **not** on the caption latency path.

```mermaid
sequenceDiagram
    autonumber
    actor U as Listener (browser)
    participant LK as LiveKit remote audio
    participant FE as useLiveCaptions hook
    participant ASR as ASR microservice (mock)
    participant BE as Spring backend
    participant DB as Postgres (captions)

    U->>FE: toggleCaptions(true)
    Note over FE: null-prompt already handled in MeetingRoom (Part F, done)
    FE->>LK: collect all remote audio tracks (useTracks)
    FE->>ASR: WS open + AsrSessionConfig {meetingCode,userId,captionLanguage}
    loop while ON (~2-3s chunk)
        LK-->>FE: remote audio
        FE->>FE: mix + downsample 16k + VAD gate + Int16 chunk
        FE->>ASR: binary PCM frame
        ASR->>ASR: route by captionLanguage (logged) — MockTranscriber
        ASR-->>FE: CaptionSegment {start,end,text}
        FE-->>U: render in private captions panel
        ASR->>BE: POST /internal/meetings/{code}/captions (X-Worker-Secret)
        BE->>DB: upsert Caption(meeting,user,language) + append segment
    end
    U->>FE: toggleCaptions(false)/leave
    FE->>ASR: WS close + teardown AudioContext
```

---

## Part C — ASR microservice (new, **mock-first**)

New directory `ai/realtime-asr/` (long-lived streaming service, distinct from any batch worker):

- **`server.py`** — FastAPI app, `WS /asr`. On open, read an **`AsrSessionConfig`**
  (`meetingCode`, `userId`, `captionLanguage`) from the first WS text message (JSON) or query
  params — a DTO, not loose params. Then receive binary 16kHz mono PCM frames, accumulate
  per-connection, transcribe each ~2-3s chunk, and reply with a **`CaptionSegment`**
  `{start, end, text}` (field names/types matching Java `dto/CaptionSegment.java`:
  `start`/`end` floats in seconds, `text` string). On finalize, hand the segment to `callback.py`.
- **`transcriber.py`** — one `Transcriber` interface,
  `transcribe(chunk, session: AsrSessionConfig) -> CaptionSegment`:
  - **`MockTranscriber` (used now, default `ASR_BACKEND=mock`)** — computes `start`/`end` from
    accumulated chunk timing, returns placeholder text (cycle a few canned phrases or
    `"[captions pending — model in dev]"`). **Still runs the routing branch and logs which model
    path (`EGY`→NeMo vs `else`→Whisper) would be chosen**, so routing is demonstrable now.
  - **`ModelTranscriber` (deferred, `ASR_BACKEND=model`)** — stub class with the intended
    loading documented in comments: NeMo via
    `ASRModel.restore_from(hf_hub_download("NAMAA-Space/EgypTalk-ASR-v2","asr-egyptian-nemo-v2.0.nemo"))`
    and multilingual Whisper (`openai/whisper-small`), routing by `session.captionLanguage`
    with a language hint (`EN→en, AR→ar, FR→fr, ES→es`; `AR` stays MSA via Whisper, only `EGY`
    hits NeMo), reusing a temp-WAV for NeMo. Not wired on until models ship — no PoC exists in
    this repo to copy, so this is written from the model APIs, left unimported/guarded.
- **`callback.py`** — batches finalized segments (flush every N seconds / on silence to keep DB
  writes off the per-chunk path) and `POST`s a **`CaptionCallbackRequest`** JSON to Spring
  `POST /internal/meetings/{meetingCode}/captions` with header `X-Worker-Secret: <WORKER_SECRET>`.
- **`config.py`** — env: `ASR_BACKEND` (`mock`|`model`, default `mock`), `SPRING_URL`,
  `WORKER_SECRET`, `WHISPER_MODEL_ID`, `EGY_MODEL_ID`, `ASR_PORT`, `SAMPLE_RATE=16000`.
- **`requirements.txt`** — `fastapi`, `uvicorn[standard]`, `numpy`, `httpx` (or `requests`) now;
  `nemo_toolkit[asr]`, `transformers`, `torch`, `torchaudio`, `soundfile` listed but commented
  as the later "model backend" install.
- Optional server-side energy VAD as a safety net (client already gates).
- Add a `realtime-asr` service to `docker-compose.yml` (build context `./ai/realtime-asr`,
  expose `ASR_PORT`, env `ASR_BACKEND=mock`, `SPRING_URL=http://backend:8080`, `WORKER_SECRET`,
  on `backend-network`) and the new vars to root `.env.example`.

---

## Part D — Frontend: capture, stream, render

- **New hook** `frontend/ishara-front/src/pages/MeetingRoom/hooks/useLiveCaptions.ts`:
  - Inputs: `enabled` (`isCaptionsOpen`), `captionLanguageCode`, and the meeting/user identity
    needed for `AsrSessionConfig`. Get remote audio tracks via `useTracks([Track.Source.Microphone])`
    from `@livekit/components-react` (the lib already in use — see `MeetingStage.tsx`); use the
    `room`/`localParticipant` from `useRoomContext()` (already imported in `MeetingRoom.tsx`).
  - Build a combined `MediaStream` of **all remote participant audio tracks** via Web Audio
    (`AudioContext`, one `MediaStreamAudioSourceNode` per remote audio `MediaStreamTrack` merged
    into one node).
  - Pull Float32 PCM (`AudioWorklet`, or `ScriptProcessor` fallback), downsample to 16kHz mono,
    energy-VAD gate, accumulate ~2-3s, convert to Int16, send over a WebSocket to
    `VITE_ASR_WS_URL`. Send `AsrSessionConfig` as the first WS message.
  - On WS message, append the `CaptionSegment` to a `captions: LiveCaptionSegment[]` state
    (cap visible history, e.g. last ~50).
  - Open WS only when `enabled && captionLanguageCode`; tear down (close WS, close
    `AudioContext`) on disable/unmount; re-subscribe when remote audio tracks change.
  - Returns `{ captions }`.
- **Wire into `MeetingRoom.tsx`**: call the hook with the existing `isCaptionsOpen` +
  `captionLanguageCode` state; pass the `captions` array into `<MeetingStage … captions={captions} />`
  (around line 753).
- **Render in `MeetingStage.tsx`** (lines 81-97): add a `captions?: LiveCaptionSegment[]` prop;
  replace the static placeholder block with a mapped list of segments, showing the existing
  "Live captions will appear here…" empty-state only when `captions.length === 0`.
- **`types/meeting.types.ts`**: add `LiveCaptionSegment { start: number; end: number; text: string }`.
- **Vite**: add `VITE_ASR_WS_URL` to `frontend/ishara-front/.env` (existing file) and document it;
  follow the existing `import.meta.env.VITE_*` access pattern (`VITE_API_BASE_URL`, `VITE_WS_URL`).

---

## Part E — Persistence (Java, new internal callback)

- **`dto/caption/CaptionCallbackRequest.java`** (new) — `{ Long userId; String languageCode;
  CaptionSegment segment }` reusing existing `dto/CaptionSegment.java`. Single `@RequestBody`.
- **`controller/CaptionCallbackController.java`** (new) — `POST /internal/meetings/{code}/captions`,
  reads `@RequestHeader("X-Worker-Secret")` and rejects (401) unless it equals the configured
  secret; delegates to `CaptionService`. (No existing controller to mirror — this introduces the
  internal-callback pattern.)
- **`service/CaptionService.java`** (new) — `appendSegment(String meetingCode, CaptionCallbackRequest req)`:
  resolve `Meeting` via `MeetingService.getMeetingByCode`, `User` via `UserRepository.findById`,
  `Language` via `LanguageRepository.findById(languageCode)`; **upsert one `Caption` per
  `(meeting, user, language)`** for the session and append `req.segment` to its `captionData`
  JSONB list, then `save`. `Caption`/`CaptionSegment`/`CaptionRepository` already exist (no schema
  change). Add a finder to `CaptionRepository`, e.g.
  `Optional<Caption> findByMeetingAndUserAndLanguage(Meeting, User, Language)`.
- **`SecurityConfig.java`**: add `.requestMatchers("/internal/**").permitAll()` (auth is the
  worker-secret header check in the controller, not the user JWT — same spirit as the LiveKit
  webhook line already there).
- **Config**: add `worker.secret: ${WORKER_SECRET}` to `application.yml`; add `WORKER_SECRET` to
  root `.env.example` and to the `backend` service env in `docker-compose.yml`.

---

## Part F — Caption-language-null prompt

**Already implemented and using the new name** — `MeetingRoom.tsx` `toggleCaptions` (lines
642-648) opens language settings when `captionLanguageCode` is empty. No change.

---

## Config / env summary

- Backend `application.yml` + root `.env.example` + compose `backend`: add `WORKER_SECRET`.
- ASR service (`ai/realtime-asr/.env` + compose `realtime-asr`): `ASR_BACKEND=mock`, `SPRING_URL`,
  `WORKER_SECRET`, `WHISPER_MODEL_ID`, `EGY_MODEL_ID`, `ASR_PORT`, `SAMPLE_RATE`.
- Frontend `.env`: `VITE_ASR_WS_URL`.

---

## Verification (end-to-end)

1. **Backend builds** unchanged for A/B (already merged). `GET /api/languages/caption` returns
   caption languages including `EGY` on a fresh DB.
2. **ASR mock service**: run `ASR_BACKEND=mock`; WS `/asr` accepts a connection, parses
   `AsrSessionConfig`, and replies `CaptionSegment` placeholders for incoming PCM; logs show the
   routing branch (`EGY`→NeMo vs else→Whisper) selected from `captionLanguage`.
3. **Live captions (mock)**: enable captions in a meeting → placeholder segments stream into the
   panel within ~2-3s as audio is detected; confirm they are **private** (only the enabling user
   sees them).
4. **Persistence**: after audio, `captions` table has a row for `(meeting, user, language)` whose
   `caption_data` JSONB contains the segments; a request with a wrong/missing `X-Worker-Secret`
   is rejected.
5. **Latency decoupling**: captions still render from the WS reply even if the Spring callback is
   briefly unavailable.
6. **Null prompt (regression)**: join with no caption language set, click captions → language
   settings modal opens; after choosing, captions enable.
7. Real-model validation (`EGY`→NeMo, others→Whisper) is **deferred** until the models ship;
   flipping `ASR_BACKEND=model` is the only intended change at that point.

---

## Questions

1. How many users with live captions enabled will be handled in case they use the same language or diffrerent ones?
2. Only the remote audio tracks from the speaking user are sent to the ASR microservice, what about the local audio tracks?
3. What are the start and end fields purpose in the caption segments?