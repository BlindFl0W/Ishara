# Backend Overview

---

## Tech Stack

| Component | Version | Notes |
|-----------|---------|-------|
| Spring Boot | 4.0.2 | Parent POM |
| Java | 21 | LTS release |
| Maven | Wrapper (mvnw) | No global install needed |
| PostgreSQL | 18 Alpine | Via Docker or local |
| Lombok | Latest (managed by Spring) | Annotation processing |
| jjwt | 0.12.5 | JWT signing/verification (HS512) |
| MinIO SDK | 8.5.17 | Object storage client |
| Apache Tika | 3.1.0 | File type validation via magic bytes |

---

## Package Structure

```
com.ss.isharaback
├── IsharaBackApplication.java      — @SpringBootApplication entry point
│
├── config/
│   ├── CorsConfig.java             — Global CORS configuration
│   ├── MinioConfig.java            — MinIO client bean configuration
│   ├── RabbitMQConfig.java         — Queue/exchange/binding definitions
│   ├── SecurityConfig.java         — Spring Security filter chain
│   ├── WebSocketAuthInterceptor.java — JWT auth on STOMP CONNECT frames
│   ├── WebSocketConfig.java        — STOMP broker + endpoints config
│   └── WebSocketEventListener.java — Auto-leave on WS disconnect
│
├── controller/
│   ├── AuthController.java         — /api/auth/* (register, login, refresh, logout, me)
│   ├── LanguageController.java     — /api/languages/* (list, filter by type)
│   ├── LiveKitTokenController.java — /api/livekit/token (LiveKit auth token issuance)
│   ├── LiveKitWebhookController.java — /api/livekit/webhook (Server-to-server webhook receiver)
│   ├── MeetingController.java      — /api/meetings/* (CRUD, host controls, ICE servers)
│   ├── MeetingSignalingController.java — STOMP @MessageMapping (chat, legacy signals)
│   ├── UserController.java         — /api/users/* (profile CRUD, search)
│   └── VideoTranslationController.java — /api/translations/* (upload, poll, history, retry, delete)
│
├── dto/                            — See MODELS_AND_DATABASE.md for full DTO catalog
│   ├── auth/                       — LoginRequest, LoginResponse, RefreshTokenRequest
│   ├── caption/                    — CaptionSegment, CreateCaptionRequest
│   ├── error/                      — ErrorResponse
│   ├── language/                   — LanguageDto
│   ├── meeting/                    — Create/Detail/Response + signal/ subfolder
│   ├── participant/                — MeetingParticipantResponse
│   ├── Recording/                  — RecordingResponse, ChatMessage
│   ├── response/                   — ApiResponse<T>, PageResponse<T>
│   ├── signlanguage/               — SignLanguageRequestResponse
│   ├── summary/                    — CreateSummaryRequest, SummaryResponse
│   ├── translation/                — TranslationRequest/Response/Message, AITranslationResult
│   └── user/                       — Registration, Update, ChangePassword, UserResponse
│
├── exception/
│   ├── AccessDeniedException.java
│   ├── DuplicateResourceException.java
│   ├── GlobalExceptionHandler.java — @RestControllerAdvice
│   ├── InvalidCredentialsException.java
│   ├── InvalidFileException.java
│   ├── ResourceNotFoundException.java
│   └── UnauthorizedException.java
│
├── mapper/
│   ├── LanguageMapper.java         — Language ↔ LanguageDto
│   ├── MeetingMapper.java          — Meeting ↔ MeetingResponse/DetailResponse/ParticipantResponse
│   ├── UserMapper.java             — User ↔ UserResponse/SummaryResponse
│   └── VideoTranslationMapper.java — VideoTranslation ↔ TranslationResponse
│
├── model/                          — See MODELS_AND_DATABASE.md for entity details
│   ├── base/BaseEntity.java        — @MappedSuperclass (createdAt, updatedAt)
│   ├── enums/                      — 7 enums (see MODELS_AND_DATABASE.md)
│   └── (10 entity classes)
│
├── repository/                     — Spring Data JPA interfaces
│   ├── CaptionRepository.java
│   ├── LanguageRepository.java
│   ├── MeetingChatRepository.java
│   ├── MeetingParticipantRepository.java
│   ├── MeetingRepository.java
│   ├── RecordingRepository.java
│   ├── SignLanguageRequestRepository.java
│   ├── SummaryRepository.java
│   ├── UserRepository.java
│   └── VideoTranslationRepository.java
│
├── security/
│   ├── CustomUserDetailsService.java — Loads user by email for Spring Security
│   ├── JwtAuthenticationEntryPoint.java — Returns 401 for unauthenticated requests
│   ├── JwtAuthenticationFilter.java — OncePerRequestFilter, extracts JWT from Authorization header
│   └── JwtTokenProvider.java       — Token generation, validation, claim extraction
│
├── service/
│   ├── AIService.java              — Calls external AI endpoint for translation
│   ├── AuthService.java            — Register, login, refresh, logout, getCurrentUser
│   ├── LanguageService.java        — Language CRUD, filtered queries
│   ├── LiveKitService.java         — LiveKit SDK interactions (tokens, server APIs)
│   ├── MeetingService.java         — Meeting lifecycle, participants, chat
│   ├── MinioStorageService.java    — Upload/download/delete videos, bucket management
│   ├── TranslationConsumer.java    — RabbitMQ @RabbitListener, processes translation jobs
│   ├── TranslationProducer.java    — RabbitMQ publisher
│   ├── UserService.java            — User CRUD, password change, search
│   └── VideoTranslationService.java — Translation lifecycle (submit, retry, delete, history)
│
└── util/
    └── SecurityUtils.java          — Static helper to get current authenticated username
```

---

## Configuration (`application.yml`)

### Key Sections

| Section | What it configures |
|---------|-------------------|
| `spring.datasource` | PostgreSQL connection + HikariCP pool (10 max, 5 min idle) |
| `spring.jpa` | Hibernate DDL auto-update, batch optimization (size 20), query plan caching |
| `spring.servlet.multipart` | Max file upload size: **500MB** |
| `spring.rabbitmq` | Host, port, credentials, retry policy (3 retries, 1s initial, 2x backoff) |
| `minio` | Endpoint, credentials, bucket name (`ishara-videos`) |
| `jwt` | Secret, access token TTL (24h), refresh token TTL (7 days) |
| `meeting` | Default max participants (10), STUN server URLs |
| `server` | Port 8080, compression enabled, HTTP/2 disabled |
| `logging` | App at DEBUG, SQL at WARN, WebSocket/Security at DEBUG |

### Database Connection Pool (HikariCP)
```yaml
maximum-pool-size: 10
minimum-idle: 5
connection-timeout: 30000    # 30s
idle-timeout: 600000         # 10min
max-lifetime: 1800000        # 30min
leak-detection-threshold: 60000  # 1min
```

---

## Build & Run

### Local Development
```bash
cd backend/ishara-back

# Set environment variables (or create backend .env)
export DB_URL=jdbc:postgresql://localhost:5432/ishara
export DB_USER=postgres
export DB_PASS=change_me
export JWT_SECRET=<base64-encoded-key>

./mvnw spring-boot:run
```

### Docker
```bash
# From project root
docker compose up backend -d --build
```

### Key Dependencies

| Library | Purpose |
|---------|---------|
| `spring-boot-starter-data-jpa` | JPA/Hibernate ORM |
| `spring-boot-starter-security` | Spring Security + filter chain |
| `spring-boot-starter-webmvc` | REST controllers |
| `spring-boot-starter-websocket` | STOMP WebSocket support |
| `spring-boot-starter-amqp` | RabbitMQ integration |
| `spring-boot-starter-validation` | Jakarta Bean Validation |
| `postgresql` | JDBC driver (runtime) |
| `lombok` | Boilerplate reduction |
| `minio` | MinIO object storage SDK |
| `tika-core` | MIME type detection via magic bytes |
| `jjwt-api/impl/jackson` | JWT creation and validation |
