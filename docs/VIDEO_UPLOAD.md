# Video Upload & Translation — Architecture

> Feature branch: `ISH-27-VIDEO-UPLOAD`. This documents the **asynchronous video → text** path:
> a user uploads a sign-language video and receives translated text + glosses. Real-time meeting
> captions are a separate feature (`docs/LIVE_CAPTIONS.md`).
>
> Part 1 describes the **current** architecture as built. Part 2 is a **review with proposed
> improvements**. Diagrams are Mermaid (render on GitHub).

---

## Part 1 — Current Architecture

### 1.1 Components

| Layer | Component | Responsibility |
|---|---|---|
| Frontend | `pages/upload/Upload.tsx` | Dropzone, client-side validation, multipart submit with progress |
| Frontend | `services/translation.service.ts` | `translate` / `getTranslation` / `getHistory` / `retry` / `delete` |
| Frontend | `hooks/useTranslationPolling.ts` | Polls `GET /translations/{id}` every 3 s until terminal |
| Frontend | `hooks/useTranslationNotifications.ts` | STOMP subscription → toast (mounted in `HomeLayout`) |
| Frontend | `contexts/TranslationContext.tsx` | Holds in-flight upload state across navigation |
| Backend | `VideoTranslationController` | `POST /api/translations`, history, retry, delete |
| Backend | `VideoTranslationService` | Orchestrates upload → persist → enqueue (transactional) |
| Backend | `MinioStorageService` | Upload / delete / presign; file validation (Tika magic bytes) |
| Backend | `TranslationProducer` | Wraps the job as a **Celery v1** message → RabbitMQ |
| Backend | `TranslationCallbackController` / `…Service` | `POST /internal/translations/{id}/complete`, persists result, pushes STOMP |
| Infra | RabbitMQ | `translation.exchange` → `translation.queue` (routing `translation.process`) |
| Infra | MinIO | Object storage, bucket `ishara-videos` |
| AI worker | `ai/production/` (Celery) | `tasks.process_translation`: MediaPipe → Conformer → Gloss-to-Text |

### 1.2 Data model — `video_translations`

| Field | Notes |
|---|---|
| `id` | identity PK |
| `uploader` | FK → users (indexed `idx_translations_user_id`) |
| `sourceSignLanguage` / `targetSpokenLanguage` | FK → languages (by `code`) |
| `videoTitle`, `videoPath` | title sanitized (HTML-stripped, ≤255); path = MinIO object key |
| `translatedText` (TEXT), `glosses` (jsonb) | filled on completion |
| `status` | `PENDING → PROCESSING → COMPLETED / FAILED` (default `PENDING`) |
| `errorMessage`, `processingTimeMs` | failure detail / timing |

Object key format: `users/{userId}/videos/{uuid}.{ext}`.

### 1.3 Full cycle — sequence

```mermaid
sequenceDiagram
    actor U as Browser (Upload.tsx)
    participant API as Spring API
    participant S3 as MinIO
    participant DB as PostgreSQL
    participant MQ as RabbitMQ
    participant W as AI Worker (Celery)

    U->>API: POST /api/translations (multipart: video + langs + title) [JWT]
    API->>API: validate — size ≤500MB, ext, client MIME, Tika magic bytes
    API->>S3: putObject users/{uid}/videos/{uuid}.ext
    S3-->>API: ok (object key)
    API->>DB: INSERT VideoTranslation (PROCESSING)
    DB-->>API: id
    API-->>U: 200 ApiResponse{ translationId, status: PROCESSING }
    Note over API,MQ: registered as afterCommit() — published only once the TX commits
    API->>MQ: publish CeleryMessage("…process_translation", kwargs={id, key, src, tgt})

    par Frontend status — polling
        loop every 3 s until COMPLETED / FAILED
            U->>API: GET /api/translations/{id}
            API->>DB: SELECT
            API-->>U: status (+ text/glosses when done)
        end
    and Worker — inference
        MQ->>W: deliver task (prefetch=1, acks_late)
        W->>S3: download video → temp file
        W->>W: MediaPipe keypoints (24fps) → Conformer CTC (glosses) → Gloss-to-Text (Arabic)
        W->>API: POST /internal/translations/{id}/complete (X-Worker-Secret)
        API->>DB: UPDATE status=COMPLETED/FAILED, text, glosses, processingTimeMs
        API-->>U: STOMP → /user/queue/translation/status (toast via HomeLayout)
        API-->>W: 200
        W->>W: delete temp file (finally)
    end
```

### 1.4 Notes on the mechanics that aren't obvious

- **Transactional enqueue.** The RabbitMQ publish is registered as an `afterCommit()` synchronization, so the worker can never receive a job for a row that isn't yet committed (avoids a callback racing an uncommitted insert).
- **Cross-language Celery bridge.** Spring has no Celery client; `TranslationProducer` hand-builds the Celery **v1** envelope (`task`, `id`, `args`, `kwargs`) and ships it via Spring AMQP. The worker (`celery_app.py`) pins `task_protocol=1` and binds the same exchange/queue/routing key so the two interop over plain JSON.
- **Two independent status channels.** The Upload page uses **3 s polling**; separately, `HomeLayout` keeps a **STOMP** subscription that renders a toast. They are not coordinated — the upload screen ignores the push and waits for its poll.
- **Worker resilience.** `acks_late` + `prefetch=1` (GPU-safe), `max_retries=3`, soft/hard time limits 300 s/360 s. Models load once on `worker_ready`. `--pool=solo` is required on Windows dev.
- **Retry/delete.** Retry re-enqueues a `FAILED` row using the existing MinIO object (no re-upload). Delete removes the object then the row (best-effort on the object).
- **Deployment.** `docker-compose.yml` runs `ai-worker` from `ai/production/`, weights mounted read-only from `ai/production/assets`; worker reaches `backend`, `minio`, `rabbitmq` over `backend-network`.

---

## Part 2 — Review & Recommended Improvements

Findings are tagged **[High] / [Med] / [Low]** by impact-to-effort.

### 2.1 Architecture

- **[High] Collapse the two status channels into one.** Polling and STOMP both exist; the upload screen polls every 3 s while a perfectly good push already fires on completion. Make the **WebSocket push the primary** signal (it already carries the full `TranslationResponse`) and keep a **single reconciling poll** only as a reconnect fallback. Removes constant DB hits and the risk of the two disagreeing.
- **[High] No terminal-state guarantee.** If the worker crashes after `acks_late` redelivery is exhausted, or the final callback never lands, the row is stuck in `PROCESSING` forever. Add (a) a **dead-letter queue** on `translation.queue`, and (b) a **timeout sweeper** (scheduled job) that fails rows stuck beyond `hardLimit + grace` with a friendly message.
- **[Med] The Celery v1 hand-shake is brittle.** The contract lives implicitly in two places (Java `CeleryMessage` + Python task signature) with no shared schema; a field rename or protocol bump silently breaks delivery. Options: define the **job as a plain versioned JSON contract** consumed by a thin worker entrypoint (drop the Celery-envelope emulation), or generate both sides from one schema. At minimum, add a contract test that publishes from Java and asserts the worker decodes it.
- **[Med] Result is lost if the callback fails after successful inference.** The expensive work is done, but `post_callback` just raises — the row stays `PROCESSING` and a retry re-runs inference from scratch. Retry the callback with backoff independent of the task (and/or persist the result first). Because retries imply duplicate deliveries, the callback must be **idempotent** (dedupe by delivery id) — see §2.6.
- **[Low] Storage has no lifecycle.** Videos live forever unless the user deletes them. Add a MinIO retention/lifecycle policy (or a purge job) and decide whether the source video is even needed after `COMPLETED`.

### 2.2 Performance

- **[High] Stop streaming 500 MB through Spring.** Today the file goes **browser → Spring → MinIO**, and Spring reads it twice (once for `putObject`, once for Tika). Switch to **presigned `PUT` direct to MinIO**: the browser uploads straight to storage; Spring only mints the URL and later verifies the object. This removes the API from the data path, halves bandwidth, and frees request threads/heap.
- **[Med] Inference throughput is a single-lane road.** `prefetch=1` + `--pool=solo` means one job at a time; `solo` is a Windows-dev crutch. For production, run **multiple workers** (or a GPU worker pool) consuming the same queue, and size concurrency to GPU memory. The queue already supports fan-out — only the deployment needs to scale.
- **[Med] Polling cost scales with users.** N concurrent uploads = N×(1/3 s) status queries. Eliminated for free by the WS-first change in 2.1.
- **[Low] Long-video ceiling.** Hard limit 360 s will fail long clips. Consider chunked/segmented inference or surfacing a max-duration limit up front.

### 2.3 Security

- **[High] Turn the worker callback into a signed webhook.** Today it's a static `X-Worker-Secret` compared with `.equals` (timing-attackable). Sign the request body instead — `X-Signature: HMAC-SHA256(body, secret)` plus a timestamp — and verify with a constant-time compare (`MessageDigest.isEqual`), rejecting stale timestamps to block replay. Drop the `change_me` default for `worker.secret` (fail fast if unset outside dev). The repo already has this pattern in `LiveKitWebhookController` (signature-verified LiveKit webhook) to mirror. See §2.6.
- **[High] Add upload quotas / rate limits.** Any authenticated user can upload unlimited 500 MB files → storage exhaustion and worker DoS. Enforce per-user concurrent-job caps, a daily size/byte quota, and a request rate limit.
- **[Med] Harden the `/internal/**` surface.** It's `permitAll` at the filter chain and guarded only by the header check in the controller. Keep the secret, but also **network-segment** it (the callback path should not be reachable from the public ingress) — ideally a separate internal listener or mTLS between worker and backend.
- **[Med] Lock down CORS for production.** `allowedOriginPatterns("*")` with `allowCredentials(true)` is a dev setting; pin to known origins before shipping.
- **[Low] Treat worker output as untrusted.** `translatedText` / `glosses` are stored verbatim. React escapes on render (low XSS risk), but add a length cap and basic sanitization so a malformed worker response can't bloat the row or leak a raw stack trace to the UI.

### 2.4 User-friendliness

- **[High] Show real processing progress, not just a spinner.** After upload hits 100 %, the user sees "this may take a moment" indefinitely. Emit **stage events** from the worker (queued → extracting keypoints → recognizing → translating) over the existing WS channel and render a stepper or percentage. Optionally show **queue position** / ETA.
- **[Med] Make the upload page resilient & resumable.** Polling stops on the first network blip; switching to WS-first (2.1) fixes resilience. Also let the user **navigate away and come back** (or reload) and rejoin the live status from history.
- **[Med] Friendly failure messages.** Surface mapped messages instead of the raw worker `errorMessage`; offer the existing **Retry** inline on failure.
- **[Low] Add cancel.** No way to abort an in-flight translation; a cancel that tombstones the row and (best-effort) revokes the task would help.
- **[Low] Deliver the promised "speech".** The page subtitle says "text **and speech**" but only text is produced — either add TTS of the result or adjust the copy. (This matters for the target audience.)

### 2.5 Proposed target architecture

```mermaid
flowchart LR
    subgraph Client
      UP[Upload.tsx]
    end
    subgraph Backend[Spring API]
      C[Translation Controller]
      SW[Timeout Sweeper ⏱]
    end
    S3[(MinIO)]
    DB[(PostgreSQL)]
    MQ{{RabbitMQ + DLQ}}
    subgraph Workers[AI Worker pool]
      W1[worker 1]
      W2[worker N]
    end

    UP -- 1. init: filename,size,langs --> C
    C -- 2. presigned PUT url --> UP
    UP -- 3. PUT video direct --> S3
    UP -- 4. commit --> C
    C -- verify object --> S3
    C -- INSERT/UPDATE --> DB
    C -- 5. enqueue (after commit) --> MQ
    S3 -. ObjectCreated event backstop .-> C
    MQ --> W1
    MQ --> W2
    W1 -- download --> S3
    W1 -- stage events + signed result webhook --> C
    C -- 6. STOMP push (primary) --> UP
    SW -. fails stuck rows .-> DB
    MQ -. poison msgs .-> MQ
```

The two backend↔backend edges are **webhooks**, and both are hardened (see §2.6):
`S3 -. ObjectCreated .-> C` is MinIO's bucket-event backstop for the direct upload, and
`W1 -- signed result webhook --> C` is the worker callback with a signed, idempotent payload.

```mermaid
sequenceDiagram
    actor U as Browser
    participant API as Spring API
    participant S3 as MinIO
    participant DB as PostgreSQL
    participant MQ as RabbitMQ (+DLQ)
    participant W as AI Worker pool

    U->>API: POST /api/translations/init (filename, size, langs) [JWT]
    API->>API: check quota + type + size
    API->>DB: INSERT translation (PENDING)
    API->>S3: presign PUT (object key, short TTL)
    API-->>U: { translationId, uploadUrl }
    U->>S3: PUT video directly (native upload progress)
    alt client sends commit
        U->>API: POST /api/translations/{id}/commit
    else commit abandoned (tab closed)
        S3-->>API: ObjectCreated webhook (backstop)
    end
    API->>S3: stat object (exists, size, content-type)
    API->>DB: status = QUEUED
    API->>MQ: enqueue job (afterCommit)
    API-->>U: 202 Accepted — subscribe via WS

    MQ->>W: deliver (pool scales horizontally)
    W->>API: stage: PROCESSING / extracting / translating
    API-->>U: STOMP stage events (progress UI)
    W->>S3: download
    W->>W: inference
    W->>API: POST /internal/.../complete (HMAC-signed body + delivery id; mTLS)
    API->>API: verify signature, dedupe by delivery id (idempotent)
    API->>DB: COMPLETED / FAILED
    API-->>U: STOMP push (primary; poll only as fallback)
    Note over API,DB: Timeout sweeper fails rows stuck > hardLimit+grace; DLQ captures poison messages
```

### 2.6 Webhooks & callbacks

A **webhook** is a server-to-server HTTP callback to a URL the receiver registered. It is *not* a
browser-facing channel — the upload UI still gets status over WebSocket/poll (§2.1). Webhooks apply
only to the two **backend↔backend** edges of the target design, and both should be hardened rather
than trusting a plain shared header.

| Edge | Purpose | Hardening |
|---|---|---|
| Worker → Backend (`POST /internal/translations/{id}/complete`) | Deliver the result / failure | HMAC-signed body + timestamp (constant-time verify, reject replays); **idempotent** via a delivery id so retried deliveries don't double-apply; retried with backoff |
| MinIO → Backend (`ObjectCreated`) | Backstop for the presigned direct upload | Fires when the object lands, so an abandoned `/commit` (tab closed after PUT) still gets enqueued/reconciled. MinIO can target **AMQP (RabbitMQ)** directly — which you already run — so it needn't be HTTP |

The worker callback already exists today as an unsigned static-secret POST; the change is to *sign
and dedupe* it, mirroring the existing `LiveKitWebhookController`. The MinIO event is the one net-new
webhook, and it's worthwhile only because the presigned upload (§2.2, rec #1) removes Spring from the
data path — without that change the backend already knows the object landed and the backstop is
redundant.

**Not recommended (yet):** a general *outbound* webhook platform that lets external systems subscribe
to translation-completed events (endpoint registry, delivery queue, per-endpoint retry/DLQ, secret
rotation). It's the classic "webhooks" feature, but it only earns its surface area once a real
third-party consumer exists — YAGNI for the current scope.

### 2.7 Priority summary

| Priority | Change | Area |
|---|---|---|
| 1 | Presigned direct-to-MinIO upload (Spring out of the data path) | Perf / Arch |
| 2 | WS-first status; polling only as reconnect fallback | Arch / UX |
| 3 | DLQ + timeout sweeper for stuck/poison jobs | Arch |
| 4 | Signed + idempotent worker webhook; remove `change_me` default; network-segment `/internal` | Security |
| 5 | Per-user upload quotas / rate limits | Security |
| 6 | Stage-based progress UI + friendly errors + inline retry | UX |
| 7 | Worker pool (drop `solo`/prefetch=1 in prod); GPU concurrency | Perf |
| 8 | Versioned job contract + contract test (replace implicit Celery-v1 coupling) | Arch |
| 9 | MinIO `ObjectCreated` webhook backstop for abandoned commits (pairs with #1) | Arch |
```
