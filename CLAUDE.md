# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Ishara is an AI-powered sign-language / speech translation platform. It has two product surfaces:
1. **Async video translation** — upload a sign-language video, get back text + glosses.
2. **Real-time meetings** — LiveKit-based video calls with live captions (server-side ASR).

It is a polyglot monorepo with three runnable apps plus a Docker Compose stack that wires up all infrastructure.

| Path | App | Stack |
|---|---|---|
| `backend/ishara-back/` | REST + WebSocket API | Spring Boot 4, Java 21, Maven |
| `frontend/ishara-front/` | SPA | Vite 7 + React 19 + TypeScript + Tailwind v4 |
| `ai/caption-agent/` | Live-caption ASR worker | Python, `livekit-agents` |
| `ai/` (models, datasets, evaluations, demo) | ML research & weights | Python, PyTorch, NeMo, faster-whisper |
| `legacy-frontend/` | Old SPA — **not** part of the build | — |

## Commands

Run each app from its own directory. On Windows use `mvnw.cmd`; the `./mvnw` form below works in the Bash tool / Git Bash.

### Backend (`backend/ishara-back/`)
```bash
./mvnw spring-boot:run                       # run API on :8080 (needs DB + env, see below)
./mvnw clean package                          # build jar (runs tests)
./mvnw clean package -DskipTests              # build without tests
./mvnw test                                   # all tests
./mvnw test -Dtest=ClassName                  # single test class
./mvnw test -Dtest=ClassName#methodName       # single test method
```
Local (non-Docker) runs read DB connection from **`DB_URL` / `DB_USER` / `DB_PASS`** env vars (plus `JWT_SECRET`), *not* the root `.env` — that file is for Docker Compose. In Docker these are overridden by `SPRING_DATASOURCE_*`. There is effectively only a context-load smoke test today.

### Frontend (`frontend/ishara-front/`)
```bash
npm install
npm run dev        # Vite dev server on :5173, proxies /api and /ws to :8080
npm run build      # tsc -b && vite build
npm run lint       # eslint
npm run preview    # serve the production build
```
No test runner is configured.

### Caption agent (`ai/caption-agent/`)
```bash
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt          # runtime (mock ASR)
.venv/Scripts/python.exe -m pip install -r requirements-model.txt    # real models (ASR_BACKEND=model)
.venv/Scripts/python.exe agent.py dev                  # auto-dispatch to all rooms
.venv/Scripts/python.exe -m pytest -v                  # unit tests (after requirements-dev.txt)
```

### Full stack (Docker Compose, from repo root)
```bash
docker compose up -d --build      # postgres, adminer, minio, rabbitmq, redis, livekit, backend, frontend
docker compose --profile captions up --build   # also build/run the caption-agent (see gotcha below)
docker compose down -v            # stop and wipe all volumes
```
App entrypoint is **http://localhost** (Nginx). Other consoles: backend `:8080`, Adminer `:8081`, MinIO `:9001`, RabbitMQ `:15672`, LiveKit `:7880`.

## Architecture

### Request paths
- **REST** (`/api/**`): CRUD, auth, meeting management, video-translation submission. Every response is wrapped in the `ApiResponse<T>` envelope `{ success, message, data, timestamp }`; errors use `ErrorResponse`. JWT Bearer in `Authorization`.
- **WebSocket / STOMP** (`/ws`, SockJS fallback `/ws-sockjs`): meeting chat and the caption demand signal. JWT is validated on every STOMP frame by `WebSocketAuthInterceptor` (the HTTP handshake itself is `permitAll`). In-memory Simple Broker; topics under `/topic/meeting/{code}/...`, private under `/user/queue/...`.
- **RabbitMQ** (`translation.requests`): async video-translation jobs. `TranslationProducer` → queue → `TranslationConsumer` → `AIService`.
- **LiveKit SFU**: all meeting *media*. The backend only mints role-scoped access tokens (`LiveKitService`) and reacts to room webhooks (`LiveKitWebhookController`); it never touches media.

> **Doc staleness:** `README.md` and `docs/ARCHITECTURE.md` still describe the *old* WebRTC **mesh** topology (peer-to-peer, ≤10 participants, STOMP offer/answer/ICE signaling). The code has since moved to **LiveKit SFU** (`livekit` + `redis` compose services, `LiveKitService`, `default-max-participants: 50`). Trust the code over those two docs for anything meeting-related; `docs/LIVE_CAPTIONS.md` is current.

### Async video-translation pipeline
`POST /api/translations` (multipart) → store in MinIO (`users/{userId}/videos/{uuid}.ext`), DB row `status=PROCESSING` → publish to RabbitMQ → `TranslationConsumer` calls `AIService.translate(...)` → write `translatedText` + glosses, `status=COMPLETED` → frontend polls `GET /api/translations/{id}`.
**`AIService` is currently a mock** (returns hard-coded text after a sleep). Real model integration lives under `ai/models/` and is not yet wired in.

### Live captions pipeline (`ai/caption-agent/`)
A hidden LiveKit Agents worker subscribes to each speaker's audio track, runs energy VAD, buffers ~2–3s, transcribes, and forwards segments over LiveKit's transcription stream (frontend reads `RoomEvent.TranscriptionReceived`, **not** `useTranscriptions()` — the self-hosted server does not bridge them). Key behaviors:
- **Demand gate:** the agent only transcribes while `room.metadata.captionsActive` is true. The backend sets that flag when ≥1 participant subscribes via STOMP `/app/meeting/{code}/captions/{subscribe,unsubscribe}`, and clears it after a ~3s grace once the last watcher leaves.
- **Model routing by spoken language:** `spokenLanguageCode` (in each participant's LiveKit metadata) selects the model — **EN → faster-whisper `base.en`**, **EGY → NeMo EgypTalk**, loaded lazily. `ASR_BACKEND=mock` (default in plain compose) swaps only the transcribe step for placeholder text.
- **Persistence:** finalized utterances are batched and POSTed to `POST /internal/meetings/{code}/captions` with an `X-Worker-Secret` header (`CaptionCallbackController`). Best-effort and decoupled from the live display path.

### Backend layout (`com.ss.isharaback`)
`config/` · `controller/` (REST + `@MessageMapping`) · `dto/` (grouped by domain) · `exception/` (custom + `GlobalExceptionHandler`) · `mapper/` (entity↔DTO) · `model/` (JPA entities + `enums/`) · `repository/` · `security/` (JWT) · `service/` (business logic; meeting logic split into `service/meeting/`) · `util/`. Meeting orchestration is decomposed into focused services (`MeetingLifecycleService`, `MeetingParticipantService`, `MeetingQueryService`, `HostModerationService`, `CaptionService`, `CaptionDemandService`, etc.) — extend the matching one rather than growing a single controller.

### Frontend layout (`src/`)
`pages/{page}/{Page}.tsx` (+ page-local `components/`), shared `components/`, `services/*.service.ts` (all HTTP goes through `apiClient` in `api.ts`), `contexts/` (global state — no Redux), `hooks/`, `layouts/`, `types/`. Routes are all declared in `App.tsx`; protected pages are lazy-loaded behind `ProtectedRoute`. Most screens use Tailwind utility classes; the meeting room (`pages/MeetingRoom/`) additionally uses CSS Modules (`*.module.css`).

## Conventions (see `docs/CONVENTIONS.md` for the full list)

**Backend:** constructor injection via Lombok `@RequiredArgsConstructor` (never field injection) · `@Data` on DTOs only, never entities · entity `equals/hashCode` by ID only, never collections · `FetchType.LAZY` everywhere · `@Transactional` on service methods (`readOnly=true` for queries), not controllers · Jakarta Validation on DTOs + `@Valid` in controllers · `OffsetDateTime` with `@CreationTimestamp`/`@UpdateTimestamp` · `@Slf4j` logging · throw the custom exceptions in `exception/`, never raw Spring exceptions from services. Schema is managed by Hibernate `ddl-auto: update` (no Flyway yet); `data.sql`/`schema.sql` seed reference data.

**Frontend:** functional components only · `interface` for object shapes / `type` for unions, mirroring backend DTOs · forms with `react-hook-form` + `zod` via `@hookform/resolvers` · icons from `lucide-react` only · services throw on error and callers handle; `apiClient` auto-redirects on 401.

**Prefer passing a single DTO/object over long parameter lists** in both languages.

## Gotchas

- **Caption agent media in Docker:** LiveKit advertises ICE candidates at its `--node-ip`. The default `127.0.0.1` works for a host browser but a containerized agent cannot use a loopback candidate. To run the agent, set `LIVEKIT_NODE_IP=<host LAN IP>` (Windows: `ipconfig` → active adapter IPv4) and use the `captions` profile.
- **`WORKER_SECRET`** must match between the `backend` and `caption-agent` containers (guards `/internal/**`).
- **HTTP/2 is disabled** on the backend on purpose — plain-HTTP WebSocket upgrade is incompatible with it. Re-enable only under TLS.
- Root `.env` is git-ignored and consumed by Docker Compose; `.env.example` documents the keys.

## Knowledge graph (graphify)

`graphify-out/` holds a generated knowledge graph of this repo. For codebase questions, prefer `graphify query "<question>"` / `graphify path "<A>" "<B>"` / `graphify explain "<concept>"` (scoped subgraphs) over broad grep; read `graphify-out/GRAPH_REPORT.md` only for whole-system review. After changing code, run `graphify update .` to keep it current (AST-only, no API cost). See `GEMINI.md`.
