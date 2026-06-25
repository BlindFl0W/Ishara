# Security

---

## Authentication Flow

```
1. User registers/logs in       →  POST /api/auth/register or /api/auth/login
2. Server validates credentials  →  BCrypt password comparison
3. JWT tokens issued             →  Access token (24h) + Refresh token (7 days)
4. Client stores tokens          →  localStorage (managed by apiClient in frontend)
5. Subsequent requests           →  Authorization: Bearer <accessToken>
6. Token expiry                  →  POST /api/auth/refresh with refreshToken
```

---

## JWT Configuration

| Setting | Value | Source |
|---------|-------|--------|
| Algorithm | HS512 (HMAC-SHA512) | `Jwts.SIG.HS512` |
| Secret | Base64-encoded key | `JWT_SECRET` env var |
| Access token TTL | 24 hours (86,400,000 ms) | `jwt.expiration` |
| Refresh token TTL | 7 days (604,800,000 ms) | `jwt.refresh-expiration` |
| Subject claim | User's email address | `userDetails.getUsername()` |
| Refresh token marker | `"type": "refresh"` claim | Distinguishes from access tokens |

### Token Structure
```
Header:  { "alg": "HS512" }
Payload: { "sub": "user@email.com", "iat": 1717135200, "exp": 1717221600 }
```

### Startup Validation
`JwtTokenProvider.@PostConstruct` validates the secret on startup:
- Checks `JWT_SECRET` is not null/blank
- Verifies it's valid Base64
- Verifies it can create an HMAC key
- Fails fast with `IllegalStateException` if invalid

---

## Spring Security Filter Chain

```
Request → CorsFilter → JwtAuthenticationFilter → SecurityFilterChain → Controller
```

### `JwtAuthenticationFilter` (OncePerRequestFilter)
1. Extracts JWT from `Authorization: Bearer <token>` header
2. Validates token signature and expiry via `JwtTokenProvider`
3. Loads `UserDetails` via `CustomUserDetailsService` (by email)
4. Sets `SecurityContextHolder.getContext().setAuthentication(...)`
5. If any step fails, continues the filter chain without authentication (returns 401 later if endpoint requires auth)

### `SecurityConfig` — Filter Chain Rules
- **Public endpoints**: `/api/auth/**`, `/api/languages/**`, `/ws/**`
- **Internal callback endpoints**: `/internal/**` (bypasses Spring Security JWT filter, secured application-side via header secret)
- **Protected endpoints**: Everything else under `/api/**`
- **Session management**: STATELESS (no HTTP sessions)
- **CSRF**: Disabled (JWT-based, no cookies)
- **Authentication entry point**: `JwtAuthenticationEntryPoint` (returns 401 JSON)

### `CustomUserDetailsService`
- Implements `UserDetailsService`
- `loadUserByUsername(email)` — loads user by email (email IS the username in JWT)
- Returns `org.springframework.security.core.userdetails.User` with empty authorities

---

## WebSocket Authentication

WebSocket connections are authenticated via STOMP protocol, not HTTP headers.

### `WebSocketAuthInterceptor` (ChannelInterceptor)

**On STOMP CONNECT:**
1. Extracts JWT from:
   - `Authorization: Bearer <token>` native STOMP header, OR
   - `token` native STOMP header (for SockJS query param approach)
2. Validates token via `JwtTokenProvider`
3. Loads `UserDetails` and sets `accessor.setUser(authentication)`
4. Caches `userId` and `email` in session attributes (avoids DB lookup on every message)

**On STOMP SUBSCRIBE:**
- Verifies `accessor.getUser()` is not null (rejects unauthenticated subscriptions)

### Session Attributes (cached at CONNECT time)
| Key | Value | Purpose |
|-----|-------|---------|
| `SESSION_USER_ID` | `Long` userId | Avoids DB lookup in `@MessageMapping` handlers |
| `SESSION_USERNAME` | `String` email | For logging |

---

## Disconnect Handling

Participant presence is strictly managed by **LiveKit Server Webhooks**.

1. `LiveKitWebhookController` receives a cryptographically signed `participant_left` webhook.
2. Calls `meetingService.handleDisconnect` with the LiveKit participant SID.
3. Sets `leftAt` timestamp and logs the `disconnectReason` (e.g. `CLIENT_INITIATED`, `NETWORK_LOST`).
4. Remaining clients detect the departure natively via the LiveKit SDK (no STOMP broadcast required).

STOMP `SessionDisconnectEvent`s are now solely logged for chat debugging purposes and do not mutate meeting state.

---

## CORS Configuration

Defined in `CorsConfig.java`:
- **Allowed origins**: Configurable (typically `*` for development)
- **Allowed methods**: GET, POST, PUT, PATCH, DELETE, OPTIONS
- **Allowed headers**: All
- **Credentials**: Allowed

WebSocket endpoints also use `.setAllowedOriginPatterns("*")` in `WebSocketConfig`.

---

## Authorization Patterns

| Pattern | Usage | Example |
|---------|-------|---------|
| `@PreAuthorize("isAuthenticated()")` | Endpoint requires any valid JWT | Most endpoints |
| Class-level `@PreAuthorize` | All endpoints in controller require auth | `MeetingController` |
| Manual ownership check | Service layer verifies user owns the resource | `UserController.updateUser()`, `VideoTranslationService.getOwnedTranslation()` |
| No auth | Public endpoints | `AuthController.register/login`, `LanguageController` |

### Ownership Enforcement
The backend enforces that users can only modify their own resources:
- `UserController`: Compares `SecurityUtils.getCurrentUsername()` with the target user's email
- `VideoTranslationService`: Compares `uploader.email` with the requesting user's email
- Throws `UnauthorizedException` or `AccessDeniedException` on mismatch

### Worker Callback Authentication
- **Endpoint**: `/internal/translations/{id}/complete`
- **Mechanism**: Header-based key authentication.
- **Header**: `X-Worker-Secret`
- **Validation**: `TranslationCallbackController` reads the header and compares it against the configured `WORKER_SECRET` property (loaded from the environment). If it does not match or is absent, a `403 Forbidden` response is returned.

---

## Password Security

- **Hashing**: BCrypt (via Spring Security's `PasswordEncoder`)
- **Storage**: `password_hash` column in `users` table
- **Serialization**: `@JsonProperty(access = Access.WRITE_ONLY)` on password fields in DTOs
- **Validation**: Min 8 chars, max 100 chars
- **Change flow**: Requires current password verification before accepting new password
