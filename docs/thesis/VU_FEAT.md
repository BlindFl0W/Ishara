# Video Upload & Translation

> Ishara — AI-powered sign-language / speech translation platform
> Backend: Spring Boot 4 (Java 21) · Frontend: React 19 + TypeScript · Object storage: MinIO
> Message broker: RabbitMQ · Inference: out-of-process AI worker

This chapter documents the **asynchronous video-translation** subsystem of Ishara: the feature a
user reaches by uploading a sign-language video and receiving back translated text and glosses. It
covers the design philosophy, the supporting technologies and the concepts behind them, the two
generations of the architecture (the original "first cut" and the current hardened pipeline), the
end-to-end flows with sequence diagrams, and a side-by-side account of the legacy problems and the
fixes that replaced them.

The machine-learning internals of the pipeline (landmark extraction, recognition and
gloss-to-text models) are **out of scope here** and are documented separately —
**[reference ai-worker here]**. This chapter treats the worker as a black box that consumes a job
and reports a result.

---

## Table of contents

1. [Overview of the video-upload feature](#1-overview-of-the-video-upload-feature)
2. [Technologies used and core concepts](#2-technologies-used-and-core-concepts)
3. [Architecture — legacy and current](#3-architecture--legacy-and-current)
4. [Flows & sequence diagrams](#4-flows--sequence-diagrams)
5. [Legacy drawbacks and the current fixes](#5-legacy-drawbacks-and-the-current-fixes)
6. [Summary](#6-summary)
7. [Reference — key source files](#7-reference--key-source-files)

---

## 1. Overview of the video-upload feature

Video upload is one of Ishara's two product surfaces (the other being real-time meeting captions).
Its promise is simple from the user's side: **upload a clip of sign language, get back text.**
Underneath, that single action triggers a chain of work that no user wants to wait on synchronously
— a video can be hundreds of megabytes, and inference takes seconds to minutes. The defining design
constraint of the feature is therefore **asynchrony**: the upload request must return immediately,
and the result must arrive later through a separate channel.

The feature is built around four responsibilities, deliberately kept in separate places:

| Responsibility | Owner | Why it is separated |
|---|---|---|
| **Move the bytes** (the video file) | the browser ↔ object storage (MinIO) | large binary transfer should not occupy an API thread |
| **Track the job** (metadata, status, ownership) | the Spring API + PostgreSQL | the durable record of *what was requested and how it ended* |
| **Run inference** | an out-of-process AI worker | CPU/GPU-bound work, scaled independently — **[reference ai-worker here]** |
| **Deliver the result** | WebSocket push (status), object storage (artifacts) | the user is notified the instant the job finishes |

A user's translation moves through an explicit **status lifecycle** that the whole system agrees on:

```
PENDING ──► QUEUED ──► PROCESSING ──► COMPLETED
   │           │            │
   │           │            └────────► FAILED
   └───────────┴───────────────────► CANCELLED  (terminal; late results become no-ops)
```

- **`PENDING`** — the row is reserved at upload-init, but the video is not yet in storage.
- **`QUEUED`** — the object is confirmed present and the job has been handed to the broker.
- **`PROCESSING`** — the worker has picked the job up and is running.
- **`COMPLETED` / `FAILED`** — terminal results, carrying either text + glosses or an error message.
- **`CANCELLED`** — a user-initiated terminal state that makes any *late* worker result a no-op.

This chapter is structured as a **before/after**: §3–§5 contrast a **legacy** architecture (the
first working implementation) with the **current** one. The legacy version proved the feature
end-to-end but routed every byte through the API and leaned on polling; the current version takes
the API out of the data path, makes status delivery push-first, and hardens the pipeline against
stuck, duplicated, and malicious jobs.

---

## 2. Technologies used and core concepts

The video-upload feature is a distributed pipeline, so most of its complexity lives in the
*coordination* between independent components rather than in any one of them. The technologies below
are the building blocks; the concepts are the reusable ideas they implement.

### 2.1 Object storage and presigned URLs (MinIO)

**MinIO** is an S3-compatible **object store** — it holds opaque blobs (the uploaded videos) under
string keys, rather than rows in a table or files on a local disk. Each video is stored under a
per-user key:

```
users/{userId}/videos/{uuid}.{ext}     →  bucket: ishara-videos
```

The pivotal concept is the **presigned URL**. Instead of streaming the file *through* the backend,
the backend uses its credentials to **sign** a short-lived, single-purpose URL that authorizes one
specific `PUT` to one specific object key. It hands that URL to the browser, and the browser uploads
**directly to MinIO**. The signature (AWS SigV4) encodes the method, key, expiry, and content type,
so the URL cannot be reused for anything else and stops working after a short TTL.

> **Why it matters:** the backend never has to buffer a 500 MB file in heap or hold a request thread
> open for the duration of a slow upload. It only signs a small string. This is the single biggest
> architectural difference between the legacy and current designs (§3).

A subtlety worth recording: the URL must be signed against the **hostname the browser will actually
reach** (`minio.external-endpoint`), because the SigV4 signature is host-bound, while server-side
operations use the in-cluster endpoint. The region is pinned explicitly so signing is fully local
(no network round-trip to discover it).

### 2.2 Message queue and asynchronous jobs (RabbitMQ)

**RabbitMQ** is a **message broker** implementing a producer/consumer queue. The backend (producer)
drops a small JSON **job message** onto a durable queue; the AI worker (consumer) pulls jobs from
that queue at its own pace. This decouples the two services in three important ways:

- **Temporal decoupling** — the producer does not wait for the consumer. The API responds the moment
  the job is enqueued.
- **Load levelling** — if jobs arrive faster than the worker can process them, they queue up rather
  than overwhelming it. Throughput is scaled by adding more worker replicas that share the queue.
- **Reliability** — a durable queue survives a broker restart, and **manual acknowledgement** means
  a job is only removed once a worker confirms it finished (so a worker crash mid-job redelivers it).

Two reliability concepts ride on top of the queue:

- **Dead-letter queue (DLQ):** a poison message (one that repeatedly fails) is not redelivered
  forever — after exhausting retries it is routed to a separate `translation.dlq`, where it can be
  inspected or reprocessed without blocking the main queue.
- **Transactional (publish-after-commit) enqueue:** the job is published **only after** the
  database transaction that created the row commits. This guarantees the worker can never receive a
  job that references a row that does not yet exist (or that may roll back).

### 2.3 Push-based status delivery (WebSocket / STOMP)

The result of a translation arrives asynchronously, so the client needs a way to **be told** rather
than **repeatedly ask**. Ishara uses a **WebSocket** connection carrying **STOMP** (a simple
text-based messaging protocol over WebSocket). The backend pushes a status update to one specific
user with:

```java
convertAndSendToUser(userEmail, "/queue/translation/status", response);
```

The browser holds a single subscription to `/user/queue/translation/status` and updates the UI the
instant a message arrives. This replaces **polling** — the legacy approach of issuing a
`GET /{id}` request every few seconds to check whether the job had finished. The contrast between
polling and push is a central theme of §5.

> A one-shot HTTP fetch survives as a **fallback only** — used once on page load or after a
> reconnect, to *reconcile* any update that might have been missed while the socket was down.

### 2.4 Signed, idempotent webhooks (HMAC)

When the worker finishes, it must tell the backend the result. It does so by calling an **internal
webhook** (`POST /internal/translations/{id}/complete`). Because this endpoint mutates a
translation's terminal state, it must be authenticated — but the caller is a backend service, not a
logged-in user, so JWT does not apply. Two concepts secure it:

- **HMAC request signing:** the worker computes `HMAC-SHA256` over `{timestamp}.{rawBody}` using a
  shared secret and sends it as `X-Signature` (with `X-Timestamp`). The backend recomputes the same
  HMAC and compares with a **constant-time** comparison. A short **replay window** rejects stale
  timestamps, so a captured request cannot be replayed later. This is strictly stronger than a
  static shared header, which is replayable and vulnerable to timing attacks.
- **Idempotency:** networks retry. The same "complete" callback may legitimately arrive twice. The
  backend records the **delivery id** of the callback that set the terminal status (`resultDeliveryId`)
  and treats any duplicate, or any callback for an already-finalized translation, as a **no-op**.
  Applying a result is therefore safe to attempt more than once.

### 2.5 Abuse controls — quotas and rate limiting

Because an authenticated user can trigger expensive work (storage + inference), the feature enforces
**resource quotas** (per-user max-concurrent jobs, daily job count, and daily uploaded bytes) and a
**rate limit** on the upload-init endpoint. These bound the blast radius of a misbehaving or
malicious account — without them, one user could exhaust storage or starve the worker pool.

### 2.6 Defensive safety nets

Two background mechanisms guarantee the system always reaches a terminal state:

- **Timeout sweeper:** a scheduled job force-fails any row stuck in a non-terminal state past a
  configured threshold (default 900 s), with a friendly message. No translation can hang in
  `PROCESSING` forever.
- **Storage-event reconciliation:** MinIO emits an `ObjectCreated` event (over AMQP) whenever a PUT
  completes. If a user closes the tab *after* uploading but *before* the "commit" call, that event
  is the backstop that still enqueues the job — so a successful upload is never silently lost.

---

## 3. Architecture — legacy and current

### 3.1 Legacy architecture (the first cut)

The first implementation worked end-to-end but made two structural choices that became its main
weaknesses: it routed **every byte of the video through Spring**, and it relied on **client polling**
for status.

```mermaid
flowchart TB
 subgraph Client["React SPA (browser)"]
        UP["Upload page<br>• multipart POST of the video<br>• polls GET /{id} every 3 s"]
  end
 subgraph API["Spring API"]
        VC["VideoTranslationController<br>"]
        VS["VideoTranslationService (~345 lines)<br>upload + lifecycle + queries<br>+ publish + sanitize<br>(no qouta or rate limit)"]
        MS["MinioStorageService<br>(storage gateway + file-validation policy)"]
        CB["Callback endpoint<br>/internal/** (static X-Worker-Secret)"]
  end
 subgraph Infra["Infrastructure"]
        S3[("MinIO<br>ishara-videos")]
        DB[("PostgreSQL<br>video_translations")]
        MQ[["RabbitMQ<br>translation.queue<br>(no DLQ)"]]
  end
    UP -- "multipart video<span style=background-color:>POST /api/translations (multipart)</span><br>(browser→Spring→MinIO)" --> VC
    VC --> VS
    VS -- read once to store + read again for Tika --> MS
    MS --> S3
    VS --> DB
    VS -- afterCommit publish --> MQ
    MQ --> W["AI Worker<br>(black box — [reference ai-worker here])"]
    W -- download video --> S3
    W -- POST result (static secret) --> CB
    CB --> DB
    CB -. uncoordinated STOMP toast .-> UP
    UP -- GET /{id} every 3 s --> VC
```

The video travelled **browser → Spring → MinIO**, and Spring read it **twice** (once to store it,
once for Apache Tika magic-byte validation). Status was carried by **two uncoordinated channels**: a
3-second poll on the Upload page, and a separate STOMP subscription that only rendered a toast. The
whole of the orchestration lived in one ~345-line service.

### 3.2 Current architecture

The current design takes Spring **out of the data path**, makes status delivery **WebSocket-first**,
and decomposes the monolithic service into focused single-responsibility collaborators. The browser
uploads **directly to MinIO** via a presigned `PUT`; Spring only brokers metadata, status, and the
job.

```mermaid
flowchart TB
    subgraph Client["React SPA (browser)"]
        UP["Upload page (Upload.tsx)<br/>+ useUploadQueue (init→PUT→commit)"]
        LIVE["TranslationLiveContext<br/>single STOMP subscription → statusById"]
        REC["useTranslationReconcile<br/>one-shot GET on mount/reconnect"]
        SVC["translation.service.ts<br/>init / uploadToPresigned / commit /<br/>history / retry / cancel / delete"]
    end

    subgraph API["Spring API — service/translation/*"]
        VC["VideoTranslationController<br/>/init · /{id}/commit · history · retry · cancel · delete"]
        US["TranslationUploadService<br/>init / commit / reconcile / enqueue"]
        LS["TranslationLifecycleService<br/>retry / cancel / delete"]
        QS["TranslationQueryService<br/>getById / history (read-only)"]
        GUARD["TranslationAccessGuard<br/>find-or-404 + own-or-403"]
        QUOTA["TranslationQuotaService +<br/>UploadRateLimiter"]
        VAL["VideoUploadValidator"]
        PUB["TranslationJobPublisher + TranslationProducer<br/>(Celery-v1 envelope, afterCommit)"]
        NOTIF["TranslationNotifier (STOMP push)"]
        CBS["TranslationCallbackService (signed, idempotent)"]
        SWEEP["TranslationTimeoutSweeper"]
        SEL["StorageEventListener (MinIO ObjectCreated)"]
        MGW["MinioStorageService (pure gateway: presign/stat/delete)"]
        CBC["TranslationCallbackController<br/>/internal/** (HMAC-verified)"]
    end

    subgraph Infra["Infrastructure"]
        S3[("MinIO<br/>ishara-videos<br/>emits ObjectCreated")]
        DB[("PostgreSQL<br/>video_translations")]
        MQ[["RabbitMQ<br/>translation.queue + DLQ<br/>+ storage.events.queue"]]
    end

    W["AI Worker (black box)<br/>posts stages + signed result<br/>[reference ai-worker here]"]

    UP --> SVC
    SVC -- "1. POST /init" --> VC --> US
    US --> QUOTA & VAL & GUARD
    US -- "presign PUT" --> MGW --> S3
    SVC -- "2. PUT video directly (native progress)" --> S3
    SVC -- "3. POST /{id}/commit" --> VC
    US -- "stat object → QUEUED → enqueue (afterCommit)" --> MQ --> W
    S3 -- "ObjectCreated (AMQP backstop)" --> MQ --> SEL --> US
    W -- "download" --> S3
    W -- "stage + complete (HMAC)" --> CBC --> CBS --> DB
    CBS --> NOTIF -- "STOMP push" --> LIVE --> UP
    REC -. "fallback fetch" .-> QS
    SWEEP -- "force-fail stuck rows" --> DB
```

### 3.3 Data model — `video_translations`

A single table is the durable record of every translation. The fields added for the current design
are what make status delivery, idempotency, and the safety nets possible.

| Field | Notes |
|---|---|
| `id` | identity primary key |
| `uploader` (`user_id`) | FK → users (indexed) — every query is scoped to the owner |
| `sourceSignLanguage` / `targetSpokenLanguage` | FK → languages (by `code`) |
| `videoTitle`, `videoPath` | title sanitized (≤255 chars); path = MinIO object key |
| `sizeBytes` | declared upload size (set at init) — drives the per-user daily byte quota |
| `translatedText` (TEXT), `glosses` (jsonb) | filled on completion |
| `status` | `PENDING → QUEUED → PROCESSING → COMPLETED / FAILED`, plus `CANCELLED` |
| `stage` | live worker stage for the progress UI (`EXTRACTING` / `RECOGNIZING` / `TRANSLATING`) |
| `resultDeliveryId` | delivery id of the callback that set the terminal status — **dedupes** duplicates |
| `errorMessage`, `processingTimeMs` | failure detail / timing |

### 3.4 Backend decomposition (SOLID)

The legacy `VideoTranslationService` mixed upload orchestration, lifecycle transitions, queries,
quota enforcement, job publishing, sanitization, and ownership checks in one class — a textbook
Single-Responsibility violation. The current design splits these into focused services under
`service/translation/`, each doing one thing:

- **write path** (`TranslationUploadService`) — init, commit, reconcile, enqueue;
- **lifecycle** (`TranslationLifecycleService`) — retry, cancel, delete on existing rows;
- **reads** (`TranslationQueryService`) — `getById`, history, `@Transactional(readOnly = true)`;
- **cross-cutting collaborators** — `TranslationAccessGuard` (ownership), `TranslationQuotaService`
  + `UploadRateLimiter` (abuse), `VideoUploadValidator` (type/size), `TranslationJobPublisher`
  (enqueue), `TranslationNotifier` (STOMP), `TranslationCallbackService` (apply results),
  `TranslationTimeoutSweeper` (stuck rows), `StorageEventListener` (abandoned commits).

`MinioStorageService` became a **pure storage gateway** (presign / stat / delete / key) with the
file-validation *policy* moved out into `VideoUploadValidator`.

---

## 4. Flows & sequence diagrams

### 4.1 Legacy flow — multipart upload + polling

```mermaid
sequenceDiagram
    actor U as Browser
    participant API as Spring API
    participant S3 as MinIO
    participant DB as PostgreSQL
    participant MQ as RabbitMQ (+DLQ)
    participant W as AI Worker

    U->>API: POST /api/translations/init (filename, size, contentType, langs) [JWT]
    API->>API: quota + rate-limit + type/size validation
    API->>DB: INSERT translation (PENDING)
    API->>S3: presign PUT (object key, short TTL, region-pinned)
    API-->>U: { translationId, uploadUrl }
    U->>S3: PUT video directly (native upload progress)
    alt client commits
        U->>API: POST /api/translations/{id}/commit
    else commit abandoned (tab closed after PUT)
        S3-->>MQ: ObjectCreated event (AMQP)
        MQ-->>API: storage.events.queue → reconcileFromStorageEvent
    end
    API->>S3: stat object (exists, size)
    API->>DB: status = QUEUED
    API->>MQ: enqueue job (afterCommit)
    API-->>U: 200 { status: QUEUED } — subscribe over WebSocket

    MQ->>W: deliver job
    W->>API: POST /internal/.../stage EXTRACTING (HMAC)
    API-->>U: STOMP stage push (stepper)
    W->>S3: download → temp file
    W->>W: run pipeline  [reference ai-worker here]
    W->>API: stage RECOGNIZING → TRANSLATING (HMAC)
    API-->>U: STOMP stage pushes
    W->>API: POST /internal/.../complete (HMAC body + deliveryId)
    API->>API: verify signature + timestamp, dedupe by deliveryId
    API->>DB: COMPLETED / FAILED (+ text, glosses, time)
    API-->>U: STOMP push (primary&#59; reconcile fetch only as fallback)
    Note over API,DB: Timeout sweeper fails rows stuck past threshold&#59; DLQ captures poison messages
```

The upload call returns immediately with `PROCESSING`, but the bytes travelled through Spring on the
way in, and the client learned the outcome by **asking repeatedly**.

### 4.2 Current flow — presigned upload + push status

```mermaid
sequenceDiagram
    actor U as Browser
    participant API as Spring API
    participant S3 as MinIO
    participant DB as PostgreSQL
    participant MQ as RabbitMQ (+DLQ)
    participant W as AI Worker

    U->>API: POST /api/translations/init (filename, size, contentType, langs) [JWT]
    API->>API: quota + rate-limit + type/size validation
    API->>DB: INSERT translation (PENDING)
    API->>S3: presign PUT (object key, short TTL, region-pinned)
    API-->>U: { translationId, uploadUrl }
    U->>S3: PUT video directly (native upload progress)
    alt client commits
        U->>API: POST /api/translations/{id}/commit
    else commit abandoned (tab closed after PUT)
        S3-->>MQ: ObjectCreated event (AMQP)
        MQ-->>API: storage.events.queue → reconcileFromStorageEvent
    end
    API->>S3: stat object (exists, size)
    API->>DB: status = QUEUED
    API->>MQ: enqueue job (afterCommit)
    API-->>U: 200 { status: QUEUED } — subscribe over WebSocket

    MQ->>W: deliver job
    W->>API: POST /internal/.../stage EXTRACTING (HMAC)
    API-->>U: STOMP stage push (stepper)
    W->>S3: download → temp file
    W->>W: run pipeline  [reference ai-worker here]
    W->>API: stage RECOGNIZING → TRANSLATING (HMAC)
    API-->>U: STOMP stage pushes
    W->>API: POST /internal/.../complete (HMAC body + deliveryId)
    API->>API: verify signature + timestamp, dedupe by deliveryId
    API->>DB: COMPLETED / FAILED (+ text, glosses, time)
    API-->>U: STOMP push (primary; reconcile fetch only as fallback)
    Note over API,DB: Timeout sweeper fails rows stuck past threshold; DLQ captures poison messages
```

### 4.3 The three-step upload handshake

The current upload is a **three-call handshake** rather than a single multipart POST. This is what
lets the backend stay out of the data path while still controlling validation, quotas, and the job:

| Step | Call | What happens |
|---|---|---|
| **1. Init** | `POST /api/translations/init` | Validate metadata, enforce quota + rate limit, insert the row as `PENDING`, and return a **presigned PUT URL**. |
| **2. Upload** | `PUT {uploadUrl}` (browser → MinIO) | The browser streams the file **directly to storage**, reporting native byte-progress. The backend is not involved. |
| **3. Commit** | `POST /api/translations/{id}/commit` | The backend `stat`s the object (it exists, right size), flips the row to `QUEUED`, and enqueues the job **after commit**. |

If step 3 never arrives (the user closed the tab after step 2), the **MinIO `ObjectCreated` event**
drives the same reconciliation, so the job is still enqueued.

### 4.4 Result callback (signed & idempotent)

```mermaid
sequenceDiagram
    participant W as AI Worker
    participant CBC as TranslationCallbackController<br/>(/internal/**)
    participant CBS as TranslationCallbackService
    participant DB as PostgreSQL
    participant U as Browser

    W->>CBC: POST /internal/translations/{id}/complete<br/>X-Timestamp, X-Signature, raw body
    CBC->>CBC: HMAC-SHA256({ts}.{body}) == X-Signature?<br/>(constant-time) and within replay window?
    alt signature invalid / stale
        CBC-->>W: 403 (rejected, DB untouched)
    else verified
        CBC->>CBS: processCallback(id, payload)
        alt already terminal OR duplicate deliveryId
            CBS-->>W: 200 (no-op — idempotent)
        else first valid result
            CBS->>DB: COMPLETED/FAILED (+ text, glosses, time, deliveryId)
            CBS->>U: STOMP push to /user/queue/translation/status
            CBS-->>W: 200
        end
    end
```

The same signature scheme guards the best-effort **`/stage`** ping the worker sends to drive the
progress stepper; a failed or malformed stage update never breaks the job.

---

## 5. Legacy drawbacks and the current fixes

This section is the heart of the before/after. Each row pairs a concrete legacy problem with the
mechanism that resolved it.

### 5.1 Problems in the legacy design

| Area | Problem |
|---|---|
| **Performance** | The video went **browser → Spring → MinIO**, and Spring read it **twice** (store + Tika validation). A 500 MB upload tied up a request thread and heap for the whole transfer. |
| **Status delivery** | **Two uncoordinated channels.** The Upload page polled `GET /{id}` every 3 s while a separate STOMP subscription only rendered a toast. N uploads = N×(1/3 s) DB queries, and the two channels could disagree. |
| **Reliability** | **No terminal-state guarantee.** A worker crash, an exhausted redelivery, or a lost callback could strand a row in `PROCESSING` forever. No DLQ — poison messages redelivered until manually drained. A callback that failed *after* successful inference lost the result and re-ran inference from scratch (not idempotent). |
| **Security** | The callback used a **static `X-Worker-Secret`** compared with `.equals` (timing-attackable, replayable); `/internal/**` had no signature. **No upload quotas / rate limits** — any user could upload unlimited 500 MB files (storage exhaustion + worker DoS). Worker output was stored verbatim with no length cap. |
| **UX** | After the bar hit 100 %, the user saw an **indefinite** spinner with no stage/progress and **no cancel**. Failures surfaced the **raw worker error**. Polling stopped on the first network blip and could not resume after a reload. |
| **Maintainability** | `VideoTranslationService` (~345 lines) mixed upload + lifecycle + queries + quota + publishing + sanitization + ownership (SRP violation). `MinioStorageService` mixed gateway with validation policy. Two near-duplicate text sanitizers (DRY violation). |
| **Contract** | The cross-language **Celery v1** envelope lived implicitly in two places (Java builder + Python signature) with no shared schema or test — a field rename silently broke delivery. |

### 5.2 How the current design fixes each one

| Theme | Fix |
|---|---|
| **Upload performance** | **Presigned direct-to-MinIO `PUT`.** Spring is out of the data path; the browser uploads straight to storage with native byte-progress. `/init` reserves the row + signs the URL (region-pinned, so signing needs no network call); `/commit` `stat`s the object and enqueues. |
| **No lost uploads** | **Abandoned-upload backstop.** MinIO publishes `ObjectCreated` to RabbitMQ; `StorageEventListener` reconciles a PUT whose `/commit` never arrived (tab closed), so the job is not lost. |
| **Status delivery** | **WebSocket-first.** A single `TranslationLiveContext` subscription feeds a `statusById` map; the page reads pushes directly. Polling is gone — `useTranslationReconcile` does **one** fetch on mount/reconnect as the only fallback. Survives reload and reconnect. |
| **Progress visibility** | **Live stage stepper.** The worker posts `EXTRACTING → RECOGNIZING → TRANSLATING` (best-effort, never breaks the job); the frontend renders a stepper instead of an indefinite spinner. |
| **Terminal-state guarantee** | **DLQ + timeout sweeper.** `translation.queue` dead-letters poison messages to `translation.dlq`; `TranslationTimeoutSweeper` force-fails rows idle past the threshold (default 900 s) with a friendly message. |
| **Callback safety** | **Signed, idempotent webhook.** HMAC-SHA256 over `{timestamp}.{body}`, constant-time compare, replay window, and dedupe by `deliveryId`. `worker.secret` has **no default** — the app fails fast at startup if unset/blank/`change_me`. |
| **Abuse resistance** | **Quotas & rate limit.** Per-user max-concurrent (3), daily-count (50), daily-bytes (2 GiB); `/init` capped at 5 / 60 s. |
| **Output hygiene** | **`TextSanitizer`** — one place that caps/strips title (≤255) and result text (≤5000). |
| **UX** | **Cancel** in flight; **inline Retry** on failure (re-enqueues the existing object, no re-upload); **friendly error messages** mapped from raw worker text; a **result card** with Copy, gloss chips, processing time, and **Listen** (TTS). |
| **Maintainability** | **SOLID decomposition** — focused single-responsibility services in `service/translation/`; `MinioStorageService` reduced to a pure gateway; dead legacy multipart `translate()` + Tika path removed. |
| **Contract** | **Versioned job contract** — `schemaVersion` explicit on both sides and covered by `TranslationJobContractTest`. |

### 5.3 The big picture of the change

```mermaid
flowchart LR
    subgraph Legacy
        L1["bytes through Spring (×2 reads)"]
        L2["poll every 3 s"]
        L3["static secret"]
        L4["no DLQ / no sweeper"]
        L5["345-line god service"]
    end
    subgraph Current
        C1["presigned direct-to-MinIO"]
        C2["WebSocket push + 1 reconcile"]
        C3["HMAC + idempotency"]
        C4["DLQ + timeout sweeper"]
        C5["SOLID service split"]
    end
    L1 --> C1
    L2 --> C2
    L3 --> C3
    L4 --> C4
    L5 --> C5
```

---

## 6. Summary

Ishara's video-upload feature is an **asynchronous, distributed translation pipeline** whose
defining requirement is that an expensive job must return immediately and report its result through
a separate channel. The current architecture realizes that requirement cleanly, and is best
understood as a deliberate evolution away from the first cut:

- **The API is out of the data path.** A **presigned `PUT`** lets the browser upload directly to
  **MinIO** object storage. Spring only signs a URL, tracks metadata, and brokers the job — it never
  buffers a large file or holds a thread open for a slow transfer. A three-step **init → upload →
  commit** handshake keeps validation, quotas, and enqueueing under the backend's control while the
  bytes flow around it.

- **Status is pushed, not polled.** A single **WebSocket/STOMP** subscription delivers status and
  live stage updates the instant they happen; a one-shot HTTP fetch survives only as a reconnect
  fallback. This replaced a brittle pair of uncoordinated channels (a 3-second poll and a detached
  toast) with one coherent, reload-surviving source of truth.

- **The pipeline always reaches a terminal state.** **Publish-after-commit** enqueueing, a
  **dead-letter queue** for poison messages, a **timeout sweeper** for stuck rows, and **MinIO
  event reconciliation** for abandoned uploads together guarantee that no job hangs in `PROCESSING`
  forever and no successful upload is silently lost.

- **The trust boundary to the worker is hardened.** The result webhook is **HMAC-signed** with a
  replay window and **constant-time** verification, and is **idempotent** via a recorded delivery
  id — so a retried or duplicated callback is safe, and a forged one is rejected. **Quotas and rate
  limiting** bound what any single account can consume.

- **The code is maintainable.** The legacy ~345-line god service is gone, replaced by focused
  single-responsibility services in `service/translation/`, a pure storage gateway, a single text
  sanitizer, and a **versioned, test-covered** cross-language job contract.

The machine-learning work that turns a video into glosses and text is intentionally encapsulated
behind the queue and the signed callback, and is documented separately —
**[reference ai-worker here]**. From the pipeline's perspective the worker is simply a consumer that
takes a job and returns a signed result, which is precisely what makes it independently scalable and
replaceable. The net result is a feature that is **cheap on the request path** (no bytes through the
API), **observable** (live stages, push status), **reliable** (no stuck or lost jobs), and **safe**
(signed, idempotent, quota-bounded).

---

## 7. Reference — key source files

| Concern | File |
|---|---|
| Upload/commit/history/retry/cancel/delete endpoints | `controller/VideoTranslationController.java` |
| Signed, idempotent worker webhook (`/internal/**`) | `controller/TranslationCallbackController.java` |
| Init / commit / reconcile / enqueue (write path) | `service/translation/TranslationUploadService.java` |
| Retry / cancel / delete (lifecycle) | `service/translation/TranslationLifecycleService.java` |
| `getById` / history (read-only) | `service/translation/TranslationQueryService.java` |
| Ownership (find-or-404 + own-or-403) | `service/translation/TranslationAccessGuard.java` |
| Per-user quotas + init rate limit | `service/translation/TranslationQuotaService.java`, `UploadRateLimiter.java` |
| Extension / MIME / size validation | `service/translation/VideoUploadValidator.java` |
| Build + publish Celery-v1 job (afterCommit) | `service/translation/TranslationJobPublisher.java`, `TranslationProducer.java` |
| Apply signed result / stage callbacks (idempotent) | `service/translation/TranslationCallbackService.java` |
| STOMP status push | `service/translation/TranslationNotifier.java` |
| Force-fail stuck rows | `service/translation/TranslationTimeoutSweeper.java` |
| MinIO `ObjectCreated` reconciliation | `service/StorageEventListener.java` |
| Pure storage gateway (presign / stat / delete) | `service/MinioStorageService.java` |
| Title / result-text caps | `util/TextSanitizer.java` |
| HMAC signature verification | `util/WebhookSignature.java` |
| Frontend upload flow (init → PUT → commit, progress, retry/cancel) | `pages/upload/Upload.tsx`, `pages/upload/hooks/useUploadQueue.ts` |
| Single STOMP subscription → status map | `contexts/TranslationLiveContext.tsx` |
| One-shot reconcile fallback | `hooks/useTranslationReconcile.ts` |
| HTTP calls (init / uploadToPresigned / commit / history / …) | `services/translation.service.ts` |
| Friendly error-message mapping | `pages/upload/uploadMessages.ts` |
| AI worker internals (pipeline, models) | **[reference ai-worker here]** |
