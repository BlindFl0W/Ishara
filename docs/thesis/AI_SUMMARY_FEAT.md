# Meeting AI Summary

> Ishara — AI-powered sign-language / speech translation platform
> Backend: Spring Boot 4 (Java 21) · Frontend: React 19 + TypeScript · Message broker: RabbitMQ
> Summarization: out-of-process summary worker (mock | Qwen) · PDF export: client-side (jsPDF + html2canvas)

This chapter documents the **meeting AI-summary** subsystem of Ishara: the feature a host reaches by
enabling *Generate AI summary* during a real-time meeting and receiving, after the meeting ends, an
AI-written summary of everything that was said — by hearing participants (speech), deaf participants
(sign), and the chat. It covers the design philosophy, the supporting technologies and the concepts
behind them, the architecture, the end-to-end flows with sequence diagrams, and the privacy and
reliability properties that shape the design.

The defining decision of the feature is that the summarizer is **text-only**: it consumes the
**already-persisted transcript** (speech captions, sign captions, and chat), **not** audio or video.
There is therefore **no media recording, no LiveKit Egress, and no second pass over the call** — the
summary is a downstream reader of data the meeting already produced for live captions. The
machine-learning internals of the summarization model itself (the Qwen map-reduce pipeline under
`ai/models/summarization of content/`) are treated here as a **black box** and documented separately
— **[reference summarization-pipeline here]**. This chapter treats that pipeline as a function that
takes a transcript string and returns a summary string.

---

## Table of contents

1. [Overview of the meeting-summary feature](#1-overview-of-the-meeting-summary-feature)
2. [Technologies used and core concepts](#2-technologies-used-and-core-concepts)
3. [Architecture](#3-architecture)
4. [Flows & sequence diagrams](#4-flows--sequence-diagrams)
5. [Privacy, reliability, and security properties](#5-privacy-reliability-and-security-properties)
6. [Summary](#6-summary)
7. [Reference — key source files](#7-reference--key-source-files)

---

## 1. Overview of the meeting-summary feature

Ishara has two product surfaces: asynchronous video translation and **real-time meetings** with live
captions. The meeting-summary feature is an *opt-in extension of the meeting surface*. Its promise
from the host's side is simple: **flip one switch, and after the meeting everyone gets an AI summary
of what happened** — readable on the site and downloadable as a PDF.

Underneath, that single switch coordinates four concerns that are deliberately kept apart:

| Responsibility | Owner | Why it is separated |
|---|---|---|
| **Capture the transcript** | the live-captions pipeline (caption agent + sign agent + chat) | the summary reuses data the meeting *already* persists — it never records media |
| **Decide *when* to capture** | the backend's caption-demand gate (a "summary hold") | capture must run for the *whole* meeting once enabled, independent of who is watching captions |
| **Summarize the text** | an out-of-process summary worker | LLM work is heavy and bursty; it runs after the meeting, off the request path |
| **Deliver the result** | email (link) + a polled web page + client-side PDF | the result is ready minutes later, so it is fetched, not pushed live |

The feature is governed by three decisions that the rest of this chapter unpacks:

- **Text-only, no media.** The summarizer reads the persisted transcript (speech `ASR` + sign `SLR`
  + `CHAT`). There is no audio/video recording and no Egress — a smaller attack surface, no large
  binaries, and no second inference pass over the call.
- **Capture is decoupled from broadcast.** Enabling summary makes the caption agent *run and persist*
  recognition for the whole meeting, **without** forcing live captions onto participants who did not
  open them. (This is the central architectural idea — see §3.2.)
- **Consent is visible.** The moment a host enables summarization, **every** participant sees a
  "Capturing for summary" indicator, and the host must confirm a dialog that spells out what is
  captured. The feature is never silent.

A summary moves through an explicit **status lifecycle** that the whole system agrees on:

```
QUEUED ──► (PROCESSING) ──► COMPLETED
   │                            
   └────────────────────────► FAILED   (empty transcript, or model error)
```

- **`QUEUED`** — the meeting ended, the transcript was assembled, and the job was published.
- **`PROCESSING`** — reserved for a worker that reports mid-run; the current worker summarizes in one
  step and reports only the terminal result, so this state exists in the model but is not emitted today.
- **`COMPLETED`** — summary text is ready; attendees have been emailed.
- **`FAILED`** — there was nothing to summarize (empty transcript) or the model failed; a friendly
  message is stored.

---

## 2. Technologies used and core concepts

Like the video-upload pipeline, most of the complexity here lives in the *coordination* between
independent components rather than in any one of them. The technologies below are the building
blocks; the concepts are the reusable ideas they implement.

### 2.1 The shared transcript and caption sources (PostgreSQL)

Everything the summary reads already exists because the meeting produced it for **live captions**.
Two recognition agents and the chat all write into one place:

- A **speech caption** (`source = ASR`) is one finalized utterance from the **caption agent**
  (faster-whisper for English, NeMo for Egyptian), posted as the agent transcribes a speaker.
- A **sign caption** (`source = SLR`) is one finalized translation from the **sign agent**
  (Arabic Sign Language → Modern Standard Arabic text), posted as a participant signs.
- A **chat line** (`source = CHAT`) is a message from the meeting chat.

The crucial design choice is that speech and sign captions **share one `captions` table**,
distinguished only by a `source` column. That is what lets the summary read a **single,
time-ordered transcript that represents both hearing and deaf participants** — exactly the inclusive
artifact a sign-language platform should produce. The summary feature added the `source` column and a
backend handler so that *sign* output is persisted alongside speech (previously only speech was
written).

### 2.2 Demand-gated capture and the "summary hold" (LiveKit room metadata)

The caption agent is expensive, so it does not transcribe unless asked. It reads a room-level flag,
**`captionsActive`** (carried in **LiveKit room metadata**), and only runs recognition while that
flag is true. The backend raises and lowers it based on **demand**:

- Normally, demand is "**is anyone watching captions?**" — each client that opens its captions panel
  registers a subscriber; the flag is on while ≥ 1 subscriber exists and clears after a short grace
  period once the last one leaves.
- The summary feature introduces a **second, independent demand source: a *summary hold*.** When the
  host enables summarization, the backend adds a hold that **pins `captionsActive = true` for the
  whole meeting**, regardless of viewers.

The pivotal concept — the one that makes this feature correct rather than merely working — is that
**capturing is decoupled from broadcasting**:

> `captionsActive` (a room flag) makes the agent **run and persist** recognition.
> `captionsOpen` (per-participant) controls who **receives** live captions on screen.
> A summary hold raises only the *former*.

So enabling summary guarantees a full transcript is *captured and stored*, **without** pushing live
captions onto participants who never opened them. The two demand sources are OR-ed: captioning is
active while `subscribers > 0 OR a summary hold exists`, and clears only when **both** are absent.

A separate room flag, **`summaryActive`**, is the **consent signal**: every client renders it as the
"Capturing for summary" indicator. Both flags are written with a **read-merge-write** so they never
clobber other host-owned room metadata (spotlight, forced mutes, feature toggles).

### 2.3 Asynchronous jobs and a dead-letter queue (RabbitMQ)

Summarization is heavy and happens *after* the meeting, so it is dispatched as an **asynchronous
job** over **RabbitMQ**, exactly mirroring the video-translation pipeline's topology:

- The backend (producer) publishes a small JSON **job message** to `summary.exchange` →
  `summary.queue`; the summary worker (consumer) pulls jobs at its own pace with **manual
  acknowledgement** and `prefetch = 1`.
- **Dead-letter queue (DLQ):** an unparseable or poison message is rejected to `summary.dlx` →
  `summary.dlq` instead of being redelivered forever.
- **Self-contained jobs:** the whole assembled transcript travels *inside* the message, so the worker
  needs **no database access** — it is a pure function of its input. The job carries a
  `schemaVersion` so the contract can evolve safely.
- **Publish-after-commit:** the job is published only **after** the transaction that created the
  `Summary` row commits (a Spring `TransactionSynchronization.afterCommit`), so the worker can never
  receive a job referencing a row that is not yet visible (or that rolls back).

> Both the backend and the worker **declare the same exchange/queue/DLQ topology** on startup, so
> either can start first. Queue arguments are immutable in RabbitMQ — if `summary.queue` already
> exists without the dead-letter args, recreate it (`docker compose down -v`) or the broker throws
> `PRECONDITION_FAILED`.

### 2.4 The summary worker and the mock/model switch (Python)

The worker (`ai/summary-agent/`) is a small standalone consumer, **not** a Celery app — plain `pika`.
It has a backend switch, **`SUMMARY_BACKEND`**, that mirrors the caption agent's `ASR_BACKEND`:

- **`mock`** (default) — emits a deterministic placeholder summary in the chosen language. The whole
  feature is demoable with **no model download and no heavy dependencies**.
- **`model`** — runs the real pipeline: it first performs **per-segment language conversion**, then
  feeds the assembled transcript to the Qwen map-reduce summarizer.

**Per-segment language conversion** is the concept that makes a *mixed-language, mixed-modality*
transcript summarizable into one coherent output. Each line is converted to the host-chosen target
according to its own source language before summarization:

| Line's origin | Target = `AR` | Target = `EN` |
|---|---|---|
| Sign (`SLR`, already MSA Arabic) | kept as-is | translated to English |
| Egyptian speech (`ASR`, `EGY`/Arabic) | normalized Egyptian → MSA | translated to English |
| English speech (`ASR`, non-Arabic) | translated to Arabic | kept as-is |

Conversion is best-effort: if a single line fails to convert, the original text is used rather than
dropping it. Only after this normalization does the worker call
`summarize_text_document(transcript)` — the **[reference summarization-pipeline here]** black box.

### 2.5 Service-to-service callback with a shared worker secret (HMAC-free)

When the worker finishes it reports the result to an **internal webhook**
(`POST /internal/meetings/{code}/summary`). Because the caller is a backend service, not a logged-in
user, JWT does not apply. This endpoint is guarded by a **shared `X-Worker-Secret` header**, compared
in **constant time** (`MessageDigest.isEqual`) so it cannot be probed by timing — the same scheme the
caption-agent callback uses, and intentionally *simpler* than the HMAC-signed, replay-windowed scheme
used by the video-translation result webhook.

The callback is **idempotent**: a duplicate callback for an already-`COMPLETED` summary is ignored,
so the worker's HTTP retries can never re-send the attendee emails.

### 2.6 Result delivery — email, polling, and client-side PDF

The result is ready minutes after the meeting, so it is **fetched, not pushed live**:

- **Email notification.** On completion, every distinct attendee is emailed a link to the summary
  page. Sending is best-effort and per-recipient, so one bad address never blocks the rest.
- **Polled page.** The summary page polls `GET /api/meetings/{code}/summary` every 3 seconds until
  the status is terminal (`COMPLETED`/`FAILED`), then renders — right-to-left when the language is
  Arabic.
- **Client-side PDF.** Download is done **entirely in the browser** with `jsPDF` + `html2canvas`
  (lazy-loaded so they don't bloat the main bundle). The server never renders a PDF and stores no
  file — the summary text in the database is the single source of truth.

---

## 3. Architecture

### 3.1 Component overview

```mermaid
flowchart TB
    subgraph Client["React SPA (browser)"]
        HC["HostControlsSidebar<br/>'Generate AI summary' + AR/EN<br/>+ consent confirm dialog"]
        TB["MeetingTopBar<br/>'Capturing for summary' indicator<br/>(reads summaryActive)"]
        DASH["Dashboard MeetingCard<br/>'View Summary' on ended meetings"]
        SUMPAGE["MeetingSummary page<br/>useSummaryPolling → render (RTL for AR)<br/>+ Download PDF (jsPDF/html2canvas)"]
    end

    subgraph API["Spring API"]
        SC["SummaryController<br/>/api/meetings/{code}/summary/{enable,disable,GET}"]
        SS["SummaryService<br/>host-only enable/disable · attendee-scoped read"]
        CDS["CaptionDemandService<br/>summary hold → captionsActive"]
        LKS["LiveKitService<br/>setRoomSummaryActive / setRoomCaptionsActive<br/>(read-merge-write room metadata)"]
        MLS["MeetingLifecycleService<br/>endMeeting / endMeetingFromWebhook"]
        SDS["SummaryDispatchService<br/>assemble transcript → Summary(QUEUED)<br/>→ publish (afterCommit)"]
        SP["SummaryProducer (RabbitTemplate)"]
        SCC["SummaryCallbackController<br/>/internal/** (X-Worker-Secret)"]
        SCS["SummaryCallbackService<br/>apply result (idempotent) → email attendees"]
        EMAIL["EmailService.sendSummaryReady"]
    end

    subgraph Agents["Recognition agents (capture)"]
        CA["caption-agent<br/>speech → captions (source=ASR)"]
        SA["sign-agent<br/>sign → captions (source=SLR)"]
    end

    subgraph Infra["Infrastructure"]
        DB[("PostgreSQL<br/>meetings · captions(source) ·<br/>meeting_chats · summaries")]
        LK["LiveKit SFU<br/>room metadata: captionsActive, summaryActive"]
        MQ[["RabbitMQ<br/>summary.queue + DLQ"]]
        SMTP["SMTP (Mailtrap)"]
    end

    W["summary-agent (worker)<br/>mock | model (per-segment convert + Qwen)<br/>[reference summarization-pipeline here]"]

    HC --> SC --> SS
    SS --> CDS --> LK
    SS --> LKS --> LK
    LK -.->|captionsActive| CA & SA
    LK -.->|summaryActive| TB
    CA -->|"POST /internal/.../captions"| DB
    SA -->|"POST /internal/.../sign-translations"| DB
    MLS --> SDS
    SDS --> DB
    SDS -->|afterCommit| SP --> MQ --> W
    W -->|"POST /internal/.../summary (X-Worker-Secret)"| SCC --> SCS --> DB
    SCS --> EMAIL --> SMTP
    DASH --> SUMPAGE -->|"GET /summary (poll 3s)"| SC
```

### 3.2 The central idea — capture decoupled from broadcast

The single most important structural decision is that **making the agent *capture* a transcript is
separate from making participants *see* captions.** `CaptionDemandService` tracks two independent
demand sources and OR-s them into the one room flag the agent reads.

```mermaid
flowchart LR
    subgraph Demand["CaptionDemandService (per meeting)"]
        SUBS["subscribers > 0<br/>(clients with captions panel open)"]
        HOLD["summary hold present<br/>(host enabled summarization)"]
    end
    OR{{"captionsActive =<br/>subscribers > 0  OR  summary hold"}}
    SUBS --> OR
    HOLD --> OR
    OR -->|true| AGENT["caption / sign agent<br/>RUNS recognition + PERSISTS captions"]
    BCAST["captionsOpen (per-participant)<br/>controls who SEES live captions"]
    AGENT -. "delivered only to<br/>participants who opted in" .-> BCAST
```

A summary hold flips `captionsActive` on **without touching any participant's `captionsOpen`**. The
result: a deaf participant who never opened captions still has their signing captured for the summary,
and a hearing participant who never opened captions is not suddenly shown live subtitles. Capture is
guaranteed; broadcast is unchanged.

When the hold is released (host disables summary, or the meeting ends), captioning stays on if anyone
is still watching; otherwise it clears after the normal grace period — a quick toggle never flaps the
agent on and off.

### 3.3 Data model

The feature touched three tables. The fields below are what make demand-gated capture, the unified
transcript, and the summary lifecycle possible.

**`summaries`** — one durable record per generated summary (newest is authoritative):

| Field | Notes |
|---|---|
| `id` | identity primary key |
| `meeting_id` | FK → meetings (indexed) |
| `status` | `QUEUED → (PROCESSING) → COMPLETED / FAILED` — drives the page's Generating…/Ready/Failed states |
| `language` | target language the host chose (`AR` / `EN`) — also selects RTL rendering |
| `summary_text` (TEXT) | the generated summary (present when `COMPLETED`) |
| `error_message` (TEXT) | failure detail (empty transcript, model error) |
| `ai_model_used` | model identifier, e.g. `mock` or `Qwen2.5-1.5B` |
| `generated_at` | `@CreationTimestamp` |

**`captions`** — gained one column so sign output can live beside speech:

| Field | Notes |
|---|---|
| `source` | `ASR` (speech) or `SLR` (sign); defaults to `ASR`. The summary reads both, time-ordered by `spoken_at`. |

**`meetings`** — gained the host's summary choice:

| Field | Notes |
|---|---|
| `summary_enabled` | `false` by default; set true while the host has summarization on |
| `summary_language` | the chosen target language (null until enabled) |

### 3.4 The job contract (`SummaryMessage`)

The RabbitMQ job is self-contained so the worker needs no DB access:

```
SummaryMessage {
  schemaVersion : int            // contract version (currently 1)
  summaryId     : long           // the QUEUED Summary row
  meetingCode   : string         // used in the result callback URL
  targetLanguage: "AR" | "EN"
  segments      : SummarySegment[]
}
SummarySegment {
  offsetSeconds : long           // seconds from meeting start — chronological ordering only
  speakerName   : string         // speaker / signer / chat author
  source        : "ASR"|"SLR"|"CHAT"
  languageCode  : string|null    // EN, EGY, ArSL… (null for chat)
  text          : string
}
```

`SummaryDispatchService` builds the `segments` list by reading every caption
(`ASR` + `SLR`, ordered by `spokenAt`) and every chat line for the meeting, stamping each with an
offset from the meeting's start, and sorting the merged list chronologically. An **empty** transcript
short-circuits to a `FAILED` summary with a friendly message instead of dispatching a job.

### 3.5 The worker backends

```mermaid
flowchart TB
    JOB["SummaryMessage from summary.queue"] --> SW{"SUMMARY_BACKEND"}
    SW -->|mock| MOCK["deterministic placeholder<br/>(speaker list + line count)<br/>in AR or EN · model = 'mock'"]
    SW -->|model| CONV["per-segment language conversion<br/>(SLR/EGY/EN → target, via Qwen LLM)"]
    CONV --> ASSEMBLE["assemble '[mm:ss] Speaker: text' transcript"]
    ASSEMBLE --> QWEN["summarize_text_document(transcript)<br/>[reference summarization-pipeline here]<br/>model = 'Qwen2.5-1.5B'"]
    MOCK --> OUT["(summary_text, model_name)"]
    QWEN --> OUT
    OUT --> CB["POST /internal/meetings/{code}/summary"]
```

The `mock` path keeps the entire end-to-end flow — enable, capture, dispatch, callback, email, view,
PDF — exercisable in plain Docker Compose with no model weights. The `model` path is opt-in
(`SUMMARY_BACKEND=model`), and the Qwen weights (~1.2 GB) are auto-downloaded on first run.

---

## 4. Flows & sequence diagrams

### 4.1 Enabling summarization (host) — consent + capture hold

```mermaid
sequenceDiagram
    actor H as Host
    participant FE as React SPA
    participant SC as SummaryController
    participant SS as SummaryService
    participant CDS as CaptionDemandService
    participant LK as LiveKit (room metadata)
    participant AG as Caption / Sign agents
    actor P as Other participants

    H->>FE: Toggle "Generate AI summary" (pick AR/EN)
    FE->>H: Consent dialog — "captions & chat will be captured…"
    H->>FE: Confirm
    FE->>SC: PUT /api/meetings/{code}/summary/enable { language } [JWT]
    SC->>SS: enableSummary(code, language)
    SS->>SS: requireHost · reject if meeting ENDED/CANCELED
    SS->>SS: meeting.summaryEnabled = true, summaryLanguage = language
    SS->>CDS: holdForSummary(code)
    CDS->>LK: captionsActive = true (pinned, ignores viewer count)
    SS->>LK: setRoomSummaryActive(code, true)
    LK-->>AG: captionsActive → run & persist ASR/SLR for the whole meeting
    LK-->>P: summaryActive → "Capturing for summary" indicator
    SC-->>FE: 200 (optimistic UI already flipped)
```

Disabling mid-meeting is the mirror image: `summaryEnabled = false`, `releaseSummaryHold` (captioning
stays on only if people are still watching), and `setRoomSummaryActive(false)` clears the indicator.

### 4.2 Meeting end → transcript assembly → dispatch

```mermaid
sequenceDiagram
    participant MLS as MeetingLifecycleService
    participant SDS as SummaryDispatchService
    participant CDS as CaptionDemandService
    participant LK as LiveKit
    participant DB as PostgreSQL
    participant MQ as RabbitMQ (summary.queue)

    Note over MLS: Host ends meeting (endMeeting)<br/>OR room_finished webhook (endMeetingFromWebhook)
    MLS->>DB: meeting.status = ENDED, actualEndTime = now
    MLS->>SDS: onMeetingEnded(meeting)
    alt summary not enabled
        SDS-->>MLS: no-op
    else summary enabled
        SDS->>CDS: releaseSummaryHold(code)
        SDS->>LK: setRoomSummaryActive(code, false)
        SDS->>DB: read captions (ASR+SLR, by spokenAt) + chat
        SDS->>SDS: build + sort SummarySegment[] by offset
        alt transcript empty
            SDS->>DB: save Summary(FAILED, "No transcript was captured")
        else has content
            SDS->>DB: save Summary(QUEUED)
            SDS->>SDS: register afterCommit synchronization
            Note over SDS,MQ: only AFTER the tx commits…
            SDS->>MQ: publish SummaryMessage (summary.exchange / summary.process)
        end
    end
```

Both meeting-end paths — the host clicking *End*, and LiveKit's `room_finished` webhook — funnel
through the same `onMeetingEnded`, so the summary is dispatched exactly once however the meeting
actually ends.

### 4.3 Worker processing + callback + email

```mermaid
sequenceDiagram
    participant MQ as RabbitMQ
    participant W as summary-agent (worker)
    participant SCC as SummaryCallbackController<br/>(/internal/**)
    participant SCS as SummaryCallbackService
    participant DB as PostgreSQL
    participant SMTP as Email

    MQ->>W: deliver SummaryMessage (prefetch=1, manual ack)
    alt unparseable message
        W->>MQ: basic_nack(requeue=false) → summary.dlq
    else valid job
        W->>W: summarize(segments, target)  [mock | model]
        Note over W: model = per-segment convert → Qwen<br/>mock = deterministic placeholder
        alt summarization ok
            W->>SCC: POST /summary { COMPLETED, summaryText, aiModelUsed } + X-Worker-Secret
        else summarization failed
            W->>SCC: POST /summary { FAILED, errorMessage } + X-Worker-Secret
        end
        W->>MQ: basic_ack
    end

    SCC->>SCC: constant-time compare X-Worker-Secret (else 401)
    SCC->>SCS: handleResult(code, request)
    alt summary already COMPLETED (duplicate callback)
        SCS-->>SCC: ignore (idempotent — no re-email)
    else first terminal result
        SCS->>DB: status = COMPLETED/FAILED (+ text / errorMessage, aiModelUsed)
        opt COMPLETED
            loop each distinct attendee
                SCS->>SMTP: sendSummaryReady(email, title, link) — best-effort
            end
        end
    end
```

### 4.4 Viewing the summary + PDF export

```mermaid
sequenceDiagram
    actor A as Attendee
    participant FE as MeetingSummary page
    participant API as SummaryController
    participant DB as PostgreSQL

    A->>FE: Open link (email) or "View Summary" (dashboard)
    loop every 3s until terminal
        FE->>API: GET /api/meetings/{code}/summary [JWT]
        API->>API: requireHostOrAttendee
        API->>DB: latest Summary for meeting
        API-->>FE: { status, language, summaryText, errorMessage, … }
        alt COMPLETED
            FE->>A: render summary (RTL if language = AR)
        else FAILED
            FE->>A: "Summary couldn't be generated" + message
        else still QUEUED/PROCESSING
            FE->>A: "Generating summary…" (keep polling)
        end
    end
    A->>FE: Download PDF
    FE->>FE: lazy-import jsPDF + html2canvas → canvas → multi-page PDF
    FE->>A: meeting-summary-{code}.pdf (entirely client-side)
```

> A meeting that *never* enabled summary has no `Summary` row, so the page's `GET` returns `404`; the
> UI shows a friendly "Summary unavailable" state rather than hiding the entry point — a deliberate
> trade to avoid an extra "does a summary exist?" query on the dashboard.

---

## 5. Privacy, reliability, and security properties

Because the feature captures what people said, its non-functional properties matter as much as the
happy path.

| Concern | Mechanism |
|---|---|
| **Consent / transparency** | A host-only confirm dialog spells out what is captured, and a room-wide `summaryActive` indicator shows **every** participant that capture is live. The feature is never silent. |
| **Minimal data** | Text-only: it reuses the transcript already persisted for live captions. No audio/video recording, no Egress, no second pass over the call. |
| **Capture ≠ surveillance creep** | A summary hold raises only `captionsActive` (run + persist), never a participant's `captionsOpen` (on-screen captions), so enabling summary does not silently change anyone's live experience. |
| **Authorization** | `enable`/`disable` are **host-only** (`requireHost`); reading a summary is restricted to the **host or an attendee** of that meeting. The whole controller requires authentication. |
| **Worker trust boundary** | The result webhook lives under `/internal/**` and requires a shared `X-Worker-Secret`, compared in **constant time**; anything else is `401`. |
| **Idempotency** | A duplicate result callback for an already-`COMPLETED` summary is ignored, so worker HTTP retries never double-send attendee emails. |
| **No lost / stuck jobs** | Publish-after-commit (no job for an invisible row); a **DLQ** for poison messages; an **empty-transcript short-circuit** to `FAILED` so a meeting with nothing to summarize still reaches a terminal, explainable state. |
| **Fault isolation** | Per-recipient best-effort email (one bad address can't block the rest); best-effort LiveKit metadata writes (a missing room can't roll back the DB); a worker exception is reported as `FAILED` rather than crashing the consumer loop. |
| **Demoability without weights** | `SUMMARY_BACKEND=mock` exercises the entire pipeline with no model download, keeping the system runnable in plain Docker Compose. |

---

## 6. Summary

Ishara's meeting-summary feature is an **opt-in, text-only, post-meeting summarization pipeline** that
turns a meeting's own transcript into an AI summary delivered to every attendee. It is best understood
through the handful of decisions that shape it:

- **It reads, it does not record.** The summarizer consumes the transcript the meeting already
  persisted for live captions — speech (`ASR`), sign (`SLR`), and chat — unified in one time-ordered
  `captions` table. There is no media recording and no Egress, which keeps the feature lightweight and
  its data footprint minimal.

- **Capture is decoupled from broadcast.** Enabling summary adds a *summary hold* that pins the
  room's `captionsActive` flag on for the whole meeting, so the recognition agents **run and persist**
  a complete transcript — **without** forcing live captions onto participants who never opened them.
  This single separation (`captionsActive` = capture, `captionsOpen` = broadcast) is what makes the
  feature both complete and unobtrusive.

- **Consent is a first-class part of the design.** A host confirm dialog and a room-wide "Capturing
  for summary" indicator make the capture visible to everyone the instant it starts.

- **The heavy work is asynchronous and self-contained.** When the meeting ends, the backend assembles
  the transcript, records a `QUEUED` summary, and — **after the transaction commits** — publishes a
  self-contained job to RabbitMQ (with a DLQ for poison messages). An out-of-process worker
  summarizes it (`mock` for demos, or per-segment language conversion + a Qwen map-reduce model) and
  reports the result through a constant-time-secret-guarded, **idempotent** internal callback.

- **Delivery meets the result where it is.** Because the summary is ready minutes later, attendees are
  **emailed** a link, the page **polls** until the summary is ready (rendering right-to-left for
  Arabic), and the **PDF is generated entirely client-side** — the database's summary text remains the
  single source of truth.

The underlying summarization model is intentionally encapsulated behind the queue and the callback —
**[reference summarization-pipeline here]** — so it is independently runnable and replaceable. The net
result is a feature that is **inclusive** (one transcript for hearing and deaf participants),
**consensual** (always visible, host-gated), **cheap on the meeting path** (no media, work deferred
to after the call), and **reliable** (no stuck or lost jobs, idempotent delivery).

---

## 7. Reference — key source files

| Concern | File |
|---|---|
| Host enable/disable + attendee-scoped read endpoints | `controller/SummaryController.java` |
| Host-only enable/disable; attendee-scoped summary read | `service/summary/SummaryService.java` |
| Meeting-end → assemble transcript → enqueue (afterCommit) | `service/summary/SummaryDispatchService.java` |
| Publish the summary job to RabbitMQ | `service/summary/SummaryProducer.java` |
| Apply worker result (idempotent) + email attendees | `service/summary/SummaryCallbackService.java` |
| Internal worker callback (`/internal/**`, `X-Worker-Secret`) | `controller/SummaryCallbackController.java` |
| Summary RabbitMQ exchange/queue/DLQ topology | `config/RabbitMQConfig.java` |
| Demand gate + the summary hold (`captionsActive`) | `service/meeting/CaptionDemandService.java` |
| Room flags `captionsActive` / `summaryActive` (read-merge-write) | `service/LiveKitService.java` |
| Meeting-end hooks (host end + room_finished webhook) | `service/meeting/MeetingLifecycleService.java` |
| Persist sign captions (`source = SLR`) | `service/meeting/CaptionService.java#recordSignTranslations` |
| Sign-translation persistence callback endpoint | `controller/CaptionCallbackController.java` |
| Summary-ready email | `service/email/EmailService.java#sendSummaryReady` |
| Entities / enums | `model/Summary.java`, `model/Meeting.java`, `model/Caption.java`, `model/enums/{SummaryStatus,SummaryLanguage,CaptionSource}.java` |
| DTOs (job, segment, callback, request, response) | `dto/summary/*`, `dto/caption/SignTranslationCallbackRequest.java` |
| Entity → response mapping | `mapper/SummaryMapper.java` |
| Worker entrypoint (consume / declare topology / ack) | `ai/summary-agent/agent.py` |
| Worker config + mock/model switch | `ai/summary-agent/settings.py` |
| Summarize: mock + model (per-segment convert + Qwen) | `ai/summary-agent/summarizer.py` |
| Worker result callback POST | `ai/summary-agent/callback.py` |
| Host toggle + AR/EN + consent dialog wiring | `pages/MeetingRoom/components/HostControlsSidebar/HostControlsSidebar.tsx`, `pages/MeetingRoom/MeetingRoom.tsx` |
| "Capturing for summary" indicator | `pages/MeetingRoom/components/MeetingTopBar/MeetingTopBar.tsx` |
| `summaryActive` room-metadata parsing | `utils/livekitMetadata.ts` |
| "View Summary" on ended meetings | `pages/dashboard/components/meeting-card/MeetingCard.tsx` |
| Summary page (render RTL + Download PDF) | `pages/meeting-summary/MeetingSummary.tsx` |
| Poll until COMPLETED/FAILED | `hooks/useSummaryPolling.ts` |
| HTTP calls (enable / disable / getSummary) | `services/meeting.service.ts` |
| Route registration (`/meetings/:code/summary`) | `App.tsx` |
| Underlying summarization model (Qwen map-reduce) | **[reference summarization-pipeline here]** |
