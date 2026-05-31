# AI Context — Quick Reference for AI Coding Assistants

> **Purpose**: Read this file first before working on any task. It tells you where to look and what patterns to follow.

---

## Project at a Glance

- **What**: Arabic Sign Language → Text translator with real-time video meetings
- **Repo root**: `Ishara/`
- **Backend**: `backend/ishara-back/` — Spring Boot 4, Java 21, Maven
- **Frontend**: `frontend/ishara-front/` — Vite 7, React 19, TypeScript, Tailwind CSS v4
- **AI/ML**: `ai/` — Python, PyTorch, Conformer + Transformer models
- **Infra**: Docker Compose (PostgreSQL, MinIO, RabbitMQ, Spring Boot, Nginx)

---

## "If You Want To..." Guide

| Task | Where to look | Pattern to follow |
|------|---------------|-------------------|
| **Add a REST endpoint** | `controller/` → `service/` → `repository/` | Copy an existing controller (e.g., `LanguageController`). Use `ApiResponse.success()` wrapper. Add `@PreAuthorize("isAuthenticated()")` if protected. |
| **Add a new entity** | `model/` + `repository/` + DTO in `dto/` | Extend `BaseEntity` for audit fields. Use `@Builder`, `@Getter`, `@Setter`. Create a `*Repository` interface extending `JpaRepository`. |
| **Add a new DTO** | `dto/{domain}/` | Use Lombok `@Data @Builder @NoArgsConstructor @AllArgsConstructor`. Group by domain (auth, meeting, user, translation, etc.). |
| **Add a mapper** | `mapper/` | Static utility class with `to*Response()` methods. No MapStruct — plain manual mapping. |
| **Add a frontend page** | `pages/{pageName}/` | Create folder with `PageName.tsx`. Add route in `App.tsx`. Lazy-load with `React.lazy()` if behind auth. |
| **Add a frontend service** | `services/` | Use `apiClient.get/post/put/delete<T>()` from `api.ts`. Return `response.data` (already unwrapped from `ApiResponse`). |
| **Add a TypeScript type** | `types/{domain}.types.ts` | Mirror the backend DTO structure. Use `interface` not `type` for objects. |
| **Add a React context** | `contexts/` | Create `{Name}Context.tsx` with provider + custom hook. Register in `AppProvider.tsx`. |
| **Add a custom hook** | `hooks/` | Prefix with `use`. Keep side effects in `useEffect`. Return object of values/functions. |
| **Add a STOMP subscription** | `services/stomp.service.ts` | Add `subscribe*` and `send*` methods. Use from within `useMeeting` hook. |
| **Add a WebRTC feature** | `hooks/useWebRTC.ts` | Modify `createPeerConnection()` for new track types. Update `useEffect` for stream sync. |
| **Add a new meeting event** | Backend: `MeetingEventType` enum + signaling controller. Frontend: handle in `useMeeting` hook. |

---

## Key Patterns

### Backend

1. **Controller → Service → Repository** pattern. Controllers never access repositories directly.
2. **`ApiResponse<T>` envelope**: Every REST response is wrapped: `{ success: true, message: "...", data: T, timestamp: "..." }`.
3. **DTOs are grouped by domain**: `dto/auth/`, `dto/meeting/`, `dto/user/`, `dto/translation/`, etc.
4. **Mappers are manual**: No MapStruct. Each mapper is a `@Component` with `to*Response()` methods.
5. **RabbitMQ publish after commit**: `TransactionSynchronizationManager.registerSynchronization()` ensures messages are only published after the DB transaction commits.
6. **WebSocket auth**: JWT validated on STOMP CONNECT frame via `WebSocketAuthInterceptor`. User ID cached in session attributes.
7. **Lazy loading everywhere**: All `@ManyToOne` and `@OneToMany` use `FetchType.LAZY`.
8. **Python Worker Async Pattern**: Spring Boot publishes jobs to RabbitMQ using Celery v1 protocol format. Python Celery worker processes them asynchronously and POSTs results back to `/internal/translations/{id}/complete` callback endpoint.

### Frontend


1. **Page-based structure**: Each page is a folder under `pages/` with its own components subdirectory.
2. **Contexts for shared state**: `LanguageContext`, `TranslationContext`, `MeetingMediaProvider`.
3. **Service layer abstraction**: All API calls go through `services/*.service.ts`, never raw `axios`.
4. **Form validation**: `react-hook-form` + `zod` schemas.
5. **Lazy loading**: Dashboard, Upload, Settings, Profile, History pages are code-split.
6. **STOMP singleton**: `stompService` is a class instance exported from `stomp.service.ts`.

---

## Common Gotchas

| Gotcha | Details |
|--------|---------|
| **WebSocket endpoint** | Use `/ws` (raw) not `/ws-sockjs`. Frontend uses `@stomp/stompjs` which supports native WebSocket. |
| **JWT in WebSocket** | Must be sent as STOMP CONNECT header `Authorization: Bearer <token>`, NOT as HTTP header. |
| **HTTP/2 is disabled** | WebSocket requires HTTP/1.1 Upgrade. HTTP/2 is only compatible with WSS (TLS). |
| **`ddl-auto: update`** | Hibernate auto-updates schema. Don't rename columns — it creates new ones instead of renaming. |
| **MinIO bucket** | Default bucket `ishara-videos` is auto-created by `MinioStorageService` on startup. |
| **Vite proxy** | Dev server proxies `/api` and `/ws` to `localhost:8080`. In Docker, Nginx handles this. |
| **Language table** | Seeded via `data.sql` on every startup (`spring.sql.init.mode: always`). Uses `ON CONFLICT DO NOTHING`. |
| **Entity equals/hashCode** | Uses ID-based equality with `getClass().hashCode()` — standard Hibernate pattern for detached entities. |
| **STOMP user addressing** | `convertAndSendToUser()` uses email as the principal name (from JWT subject). |
| **Transaction boundaries** | `@Transactional` on service methods. Controllers are NOT transactional. |
| **Worker Callback Auth** | The `/internal/**` callback endpoint is protected by `X-Worker-Secret` header, configured via `WORKER_SECRET` env var. |


---

## File Naming Conventions

### Backend (Java)
- **Entities**: `model/{EntityName}.java` (PascalCase, singular: `Meeting`, `User`)
- **Repositories**: `repository/{Entity}Repository.java`
- **Services**: `service/{Entity}Service.java`
- **Controllers**: `controller/{Entity}Controller.java`
- **DTOs**: `dto/{domain}/{PurposeDescription}.java` (e.g., `dto/meeting/CreateInstantMeetingRequest.java`)
- **Enums**: `model/enums/{EnumName}.java`

### Frontend (TypeScript/React)
- **Pages**: `pages/{pageName}/{PageName}.tsx` (folder camelCase, component PascalCase)
- **Components**: `components/{ComponentName}.tsx` or `pages/{page}/components/{ComponentName}.tsx`
- **Services**: `services/{domain}.service.ts` (camelCase)
- **Types**: `types/{domain}.types.ts`
- **Hooks**: `hooks/use{HookName}.ts`
- **Contexts**: `contexts/{Name}Context.tsx`

---

## Quick Commands

```bash
# Run backend locally
cd backend/ishara-back && ./mvnw spring-boot:run

# Run frontend locally
cd frontend/ishara-front && npm run dev

# Run everything via Docker
docker compose up -d --build

# Stop and clean all data
docker compose down -v
```
