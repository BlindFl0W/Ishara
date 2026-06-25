# Video Upload & Translation — Architecture

> Feature branch: `ISH-27-VIDEO-UPLOAD`. This documents the **asynchronous video → text** path:
> a user uploads a sign-language video and receives translated text + glosses. Real-time meeting
> captions are a separate feature (`docs/LIVE_CAPTIONS.md`). Diagrams are Mermaid (render on GitHub).
>
> - **Part 1** — the **legacy** architecture (the first cut) and the problems it had.
> - **Part 2** — the **current** architecture as built on this branch, and what each change buys.
> - **Part 3** — the **future work** still needed to make it production-ready.

---

## Part 1 — Legacy architecture & its issues

The first implementation worked end-to-end but routed every byte through Spring and leaned on
polling for status. The shape was:

```mermaid
sequenceDiagram
    actor U as Browser (Upload.tsx)
    participant API as Spring API
    participant S3 as MinIO
    participant DB as PostgreSQL
    participant MQ as RabbitMQ
    participant W as AI Worker (Celery)

    U->>API: POST /api/translations (multipart: video + langs + title) [JWT]
    API->>API: validate — size, ext, client MIME, Tika magic bytes
    API->>S3: putObject users/{uid}/videos/{uuid}.ext
    API->>DB: INSERT VideoTranslation (PROCESSING)
    API-->>U: 200 { translationId, status: PROCESSING }
    API->>MQ: publish Celery-v1 job (afterCommit)

    par Status — polling
        loop every 3 s until COMPLETED / FAILED
            U->>API: GET /api/translations/{id}
            API-->>U: status (+ text/glosses when done)
        end
    and Worker — inference
        MQ->>W: deliver task (prefetch=1, acks_late)
        W->>S3: download → temp file
        W->>W: MediaPipe → Conformer → Gloss-to-Text
        W->>API: POST /internal/.../complete (static X-Worker-Secret)
        API->>DB: UPDATE COMPLETED/FAILED
        API-->>U: STOMP toast (separate, uncoordinated channel)
    end
```

### Issues

| Area | Problem |
|---|---|
| **Performance** | The video went **browser → Spring → MinIO**, and Spring read it **twice** (once for `putObject`, once for Tika magic-byte validation). A 500 MB upload tied up a request thread and heap for the whole transfer. |
| **Status delivery** | **Two uncoordinated channels.** The Upload page polled `GET /{id}` every 3 s; separately `HomeLayout` held a STOMP subscription that only rendered a toast. N uploads = N×(1/3 s) DB queries, and the two could disagree. |
| **Reliability** | **No terminal-state guarantee.** If the worker crashed after `acks_late` redelivery was exhausted, or the final callback never landed, the row was stuck in `PROCESSING` forever. No dead-letter queue; poison messages redelivered until manually drained. If the callback failed *after* successful inference, the result was lost and a retry re-ran inference from scratch (not idempotent). |
| **Security** | The worker callback was a static `X-Worker-Secret` compared with `.equals` (timing-attackable, replayable). `/internal/**` was `permitAll` with no signature. **No upload quotas / rate limits** — any authenticated user could upload unlimited 500 MB files (storage exhaustion + worker DoS). Worker output stored verbatim with no length cap. |
| **UX** | After the upload bar hit 100 %, the user saw a spinner and "this may take a moment" **indefinitely** — no stage/progress. No **cancel**. Failures surfaced the **raw worker error** string. Polling stopped on the first network blip and could not resume after a reload. |
| **Maintainability** | `VideoTranslationService` (~345 lines) mixed upload orchestration + lifecycle + queries + quota + publishing + sanitization + ownership checks (SRP violation). `MinioStorageService` mixed a storage gateway with file-validation policy. Two near-duplicate text sanitizers (DRY violation). |
| **Contract** | The cross-language **Celery v1** envelope lived implicitly in two places (Java builder + Python task signature) with no shared schema or test — a field rename silently broke delivery. |

---

## Part 2 — Current architecture & its features

The browser now uploads **directly to MinIO** via a presigned `PUT`; Spring is out of the data path
and only brokers metadata, status, and the job. Status is **WebSocket-first**, the worker reports
**live stages**, and the whole pipeline is hardened against stuck/poison/duplicate jobs.

### 2.1 Components

| Layer | Component | Responsibility |
|---|---|---|
| Frontend | `pages/upload/Upload.tsx` | Thin composition of the dropzone, stepper, and result/error cards |
| Frontend | `pages/upload/hooks/useVideoUpload.ts` | Owns the submit flow (init → PUT → commit), progress, retry/cancel, live-status wiring |
| Frontend | `contexts/TranslationLiveContext.tsx` | Single STOMP subscription → `statusById` map (push-first status) |
| Frontend | `hooks/useTranslationReconcile.ts` | One-shot `GET /{id}` fetch on mount/reconnect — the only fallback to push |
| Frontend | `services/translation.service.ts` | `initUpload` / `uploadToPresigned` (raw PUT, no auth header) / `commitUpload` / history / retry / cancel / delete |
| Backend | `VideoTranslationController` | `POST /init`, `POST /{id}/commit`, history, `retry`, `cancel`, `delete` |
| Backend | `service/translation/TranslationUploadService` | init / commit / `reconcileFromStorageEvent` / enqueue (transactional write path) |
| Backend | `service/translation/TranslationLifecycleService` | retry / cancel / delete (transitions on existing rows) |
| Backend | `service/translation/TranslationQueryService` | `getById` / `getHistoryForUser` (`@Transactional(readOnly=true)`) |
| Backend | `service/translation/TranslationAccessGuard` | `loadOwned(id, user)` — find-or-404 + ownership-or-403 |
| Backend | `service/translation/TranslationQuotaService` + `UploadRateLimiter` | Per-user concurrent / daily-count / daily-byte quotas + init rate limit |
| Backend | `service/translation/VideoUploadValidator` | Extension / MIME / size policy (init metadata + stored-object stat) |
| Backend | `service/translation/TranslationJobPublisher` + `TranslationProducer` | Build Celery-v1 message + `afterCommit` publish |
| Backend | `service/translation/TranslationNotifier` | STOMP `convertAndSendToUser` status push (shared by callback + sweeper) |
| Backend | `service/translation/TranslationCallbackService` | Apply signed result/stage callbacks, idempotent by delivery id |
| Backend | `service/translation/TranslationTimeoutSweeper` | Scheduled job: force-fail rows stuck past the threshold |
| Backend | `service/StorageEventListener` | Consumes MinIO `ObjectCreated` (AMQP) → reconciles abandoned commits |
| Backend | `service/MinioStorageService` | Pure storage gateway: presign / stat / delete / object-key |
| Backend | `util/TextSanitizer` | One place for title (≤255, tag-strip) + result-text (≤5000, control-char-strip) caps |
| Infra | RabbitMQ | `translation.queue` (+ `translation.dlx`/`translation.dlq`) and `minio.events` → `storage.events.queue` |
| Infra | MinIO | Object storage `ishara-videos`; emits `ObjectCreated` to RabbitMQ |
| AI worker | `ai/production/` (Celery) | `tasks.process_translation`: MediaPipe → Conformer → Gloss-to-Text; posts stages + signed result |

### 2.2 Data model — `video_translations`

| Field | Notes |
|---|---|
| `id` | identity PK |
| `uploader` (`user_id`) | FK → users (indexed `idx_translations_user_id`) |
| `sourceSignLanguage` / `targetSpokenLanguage` | FK → languages (by `code`) |
| `videoTitle`, `videoPath` | title sanitized (≤255); path = MinIO object key `users/{userId}/videos/{uuid}.{ext}` |
| `sizeBytes` | declared upload size (set at init) — drives per-user daily byte quota |
| `translatedText` (TEXT), `glosses` (jsonb) | filled on completion |
| `status` | `PENDING → QUEUED → PROCESSING → COMPLETED / FAILED`, plus `CANCELLED` |
| `stage` | live worker stage (`EXTRACTING` / `RECOGNIZING` / `TRANSLATING`) for the progress UI |
| `resultDeliveryId` | delivery id of the callback that set the terminal status — dedupes duplicate deliveries |
| `errorMessage`, `processingTimeMs` | failure detail / timing |

**Status lifecycle:** `PENDING` (row reserved at `/init`, video not yet in storage) → `QUEUED`
(object confirmed at `/commit`, job enqueued) → `PROCESSING` (worker started) → `COMPLETED` / `FAILED`;
`CANCELLED` is terminal and makes any late worker result a no-op.

### 2.3 Full cycle — sequence

```mermaid
sequenceDiagram
    actor U as Browser
    participant API as Spring API
    participant S3 as MinIO
    participant DB as PostgreSQL
    participant MQ as RabbitMQ (+DLQ)
    participant W as AI Worker (Celery)

    U->>API: POST /api/translations/init (filename, size, contentType, langs) [JWT]
    API->>API: quota + rate-limit + type/size validation
    API->>DB: INSERT translation (PENDING)
    API->>S3: presign PUT (object key, short TTL, region-pinned)
    API-->>U: { translationId, uploadUrl }
    U->>S3: PUT video directly (native upload progress, Content-Type header)
    alt client commits
        U->>API: POST /api/translations/{id}/commit
    else commit abandoned (tab closed after PUT)
        S3-->>MQ: ObjectCreated event (AMQP)
        MQ-->>API: storage.events.queue → reconcileFromStorageEvent
    end
    API->>S3: stat object (exists, size)
    API->>DB: status = QUEUED
    API->>MQ: enqueue job (afterCommit)
    API-->>U: 200 { status: QUEUED } — subscribe over WS

    MQ->>W: deliver (prefetch=1, acks_late&#59; scale via replicas)
    W->>API: POST /internal/.../stage EXTRACTING (HMAC)
    API-->>U: STOMP stage push (stepper)
    W->>S3: download → temp file
    W->>API: stage RECOGNIZING → TRANSLATING (HMAC)
    API-->>U: STOMP stage pushes
    W->>API: POST /internal/.../complete (HMAC body + deliveryId)
    API->>API: verify signature + timestamp, dedupe by deliveryId
    API->>DB: COMPLETED / FAILED (+ text, glosses, time)
    API-->>U: STOMP push (primary&#59; reconcile fetch only as fallback)
    Note over API,DB: Timeout sweeper fails rows stuck > threshold&#59; DLQ captures poison messages
```

### 2.4 Features delivered

**Upload pipeline**
- **Presigned direct-to-MinIO `PUT`** — Spring is out of the data path; the browser uploads straight
  to storage with native byte-progress. `/init` reserves the row + signs the URL (region-pinned so
  signing needs no network call); `/commit` stats the object and enqueues.
- **Abandoned-upload backstop** — MinIO publishes `ObjectCreated` to RabbitMQ
  (`minio.events` → `storage.events.queue`); `StorageEventListener` reconciles a PUT whose `/commit`
  never arrived (tab closed), so the job is not lost.

**Status delivery**
- **WebSocket-first** — a single `TranslationLiveContext` subscription feeds a `statusById` map; the
  Upload page reads pushes directly. Polling is gone; `useTranslationReconcile` does **one** fetch on
  mount/reconnect as the only fallback. Survives reload and reconnect (resume by `activeTranslationId`).
- **Live stage stepper** — the worker posts `EXTRACTING → RECOGNIZING → TRANSLATING` to
  `POST /internal/translations/{id}/stage` (best-effort, never breaks the job); the frontend renders
  a stepper. `QUEUED` shows "waiting for a processor".

**Reliability & security**
- **DLQ + timeout sweeper** — `translation.queue` dead-letters poison messages to `translation.dlq`;
  `TranslationTimeoutSweeper` force-fails rows idle past `translation.timeout.threshold-seconds`
  (default 900 s) with a friendly message. The worker fails fast (no retry) on deterministic errors
  and only retries genuinely transient ones (download), so it can't loop the whole pipeline.
- **Signed, idempotent webhook** — the worker signs `HMAC-SHA256({timestamp}.{body})`
  (`X-Signature` / `X-Timestamp`), the backend verifies with a constant-time compare and a replay
  window (`worker.signature.max-skew-seconds`, default 300 s), and dedupes by `deliveryId`
  (`resultDeliveryId`). `worker.secret` has **no default** — the app fails fast at startup if it's
  unset/blank/`change_me`.
- **Quotas & rate limit** — `TranslationQuotaService` enforces per-user max-concurrent (3),
  daily-count (50), and daily-bytes (2 GiB); `UploadRateLimiter` caps `/init` requests (5 / 60 s).
- **Output hygiene** — `TextSanitizer` caps/strips title (≤255) and result text (≤5000).

**UX**
- **Cancel** an in-flight translation; **inline Retry** on failure (re-enqueues the existing object,
  no re-upload); **friendly error messages** mapped from raw worker text (`uploadMessages.ts`).
- **Result card** with Copy, gloss chips, processing time, and **Listen** (browser Web Speech TTS).

**Maintainability**
- **SOLID decomposition** — `VideoTranslationService` is gone; the write/lifecycle/query paths and
  their collaborators are focused single-responsibility services in `service/translation/`.
  `MinioStorageService` is a pure gateway. The dead legacy multipart `translate()` endpoint and its
  Tika magic-byte path were removed.
- **Versioned job contract** — `schemaVersion` is explicit on both sides and covered by
  `TranslationJobContractTest` (Java publishes, the contract is asserted).

### 2.5 Notes on the non-obvious mechanics

- **Transactional enqueue.** The RabbitMQ publish is an `afterCommit()` synchronization — a worker
  can never receive a job for an uncommitted row.
- **Cross-language Celery bridge.** Spring has no Celery client; `TranslationProducer` hand-builds the
  Celery **v1** envelope and ships it via Spring AMQP. The worker pins `task_protocol=1` and binds the
  same exchange/queue/routing key (`celery_app.py`).
- **AMQP converter trap.** `StorageEventListener` takes a raw `org.springframework.amqp.core.Message`
  (not `String`) to bypass the global `JacksonJsonMessageConverter`, which would otherwise fail to
  deserialize MinIO's event JSON into a `String` param.
- **Two MinIO endpoints.** Server-side ops use the in-cluster `minio.endpoint`; presigned URLs are
  signed against `minio.external-endpoint` (the host the browser reaches) because the SigV4 signature
  is host-bound. `minio.region` is set explicitly so signing is fully local.
- **Worker scaling.** `prefetch=1` + `--pool=solo` (MediaPipe/PyTorch aren't fork-safe); throughput
  comes from **replicas** (`docker compose up --scale ai-worker=N`) consuming the shared queue.

---

## Part 3 — Future work for production readiness

What is built is functional and hardened for the core flow; these remain before a production launch.

### 3.1 Throughput & scaling
- **[High] Real worker pool / GPU concurrency.** `prefetch=1` + `--pool=solo` is a single-lane,
  CPU-safe default. For load, run a GPU worker pool sized to GPU memory.
- **[High] Fix the scale blocker in compose.** `ai-worker` sets `container_name: ishara-ai-worker`,
  which prevents `docker compose up --scale ai-worker=N` (the comment above it says there should be
  no fixed name). Remove it before relying on horizontal scaling.

### 3.2 Network & secrets hardening
- **[High] Network-segment `/internal/**`.** It is `permitAll` at the filter chain and protected only
  by the HMAC check. Add network isolation (separate internal listener / not reachable from public
  ingress, or mTLS between worker and backend) so the signed surface isn't internet-exposed at all.
- **[High] Pin CORS for production.** Both the backend (`app.cors.allowed-origins`, default `*` with
  `allowCredentials(true)`) and MinIO (`MINIO_API_CORS_ALLOW_ORIGIN`, default `*`) must be set to the
  known app origin(s).
- **[Med] Secrets management & rotation.** Move `WORKER_SECRET` / `JWT_SECRET` / MinIO keys into a
  vault with rotation; tune the presigned-URL TTL and signature skew for the deployment.
- **[Med] TLS + re-enable HTTP/2.** HTTP/2 is intentionally off because plain-HTTP WebSocket upgrade
  is incompatible with it; behind TLS termination it can be re-enabled.

### 3.3 Storage lifecycle
- **[Med] Retention / purge policy.** Source videos are kept by default
  (`translation.delete-video-after-complete=false`). Add a MinIO lifecycle rule or purge job and
  decide whether the source is needed after `COMPLETED`. Reconcile orphaned objects (PUT but never
  committed and never reconciled).

### 3.4 Inference limits
- **[Med] Long-video handling.** The worker hard-fails clips over the frame ceiling / time limit
  (~360 s). Add chunked/segmented inference, or surface a max-duration limit up front in the UI.

### 3.5 Observability & operations
- **[Med] Metrics, tracing, and DLQ alerting.** Add per-stage timing metrics, request tracing, and an
  alert + reprocessing tool for `translation.dlq` (today messages land there but nothing watches it).
- **[Med] Test coverage.** Beyond the context-load smoke test and `TranslationJobContractTest`, add
  service/integration tests for quota enforcement, idempotent callbacks, the sweeper, and the storage
  reconcile path; an e2e test that uploads a real clip with weights present.

### 3.6 Product polish
- **[Low] Server-side speech.** "Listen" uses the browser Web Speech API; if controlled voices /
  downloadable audio are required, generate TTS server-side.
- **[Low] Queue position / ETA.** The stepper shows the stage but not position-in-queue or an ETA.
- **[Low] Outbound webhook platform.** A registry that lets external systems subscribe to
  `translation.completed` (endpoint registry, delivery queue, per-endpoint retry/DLQ, secret rotation)
  — worthwhile only once a real third-party consumer exists. YAGNI for now.

### Priority summary

| Priority | Change | Area |
|---|---|---|
| 1 | GPU worker pool; remove `ai-worker` `container_name` so `--scale` works | Throughput |
| 2 | Network-segment / mTLS `/internal/**` | Security |
| 3 | Pin backend + MinIO CORS to app origins | Security |
| 4 | MinIO storage lifecycle / purge + orphan reconcile | Storage |
| 5 | Secrets vault + rotation; TLS + HTTP/2 | Security |
| 6 | DLQ alerting + reprocessing; metrics/tracing | Ops |
| 7 | Long-video chunked inference or up-front limit | Inference |
| 8 | Service/integration/e2e test coverage | Quality |
