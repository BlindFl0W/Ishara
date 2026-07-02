# Handoff — JWT Auth: fix 30s re-login + token-lifecycle hardening

Branch: `PRODUCTION-READY`. Status: **implemented + reviewed, builds green, NOT yet run end-to-end
(Docker rebuild + multi-tab test pending).**

## Goal / what prompted it

Users had to log in again every ~30 seconds. The access token is short-lived (30s) and was
*expected* to refresh silently, but instead the session died on every expiry. Two pieces of work:
first find & fix the real cause, then harden the whole refresh-token lifecycle.

## Root cause (found via runtime logs, not static reading)

- Access token expires at 30s → the next `GET /api/auth/me` (fired by `ProtectedRoute`) returned
  **HTTP 500, not 401**. The frontend interceptor only refreshes on **401**, so `/api/auth/refresh`
  was **never called** (confirmed: 0 hits in nginx logs) → `getCurrentUser()` threw → logout → `/login`.
- **Why 500:** `/auth/me` & `/auth/logout` were `permitAll` at the URL level but
  `@PreAuthorize("isAuthenticated()")` at the method level. On an expired token, method security
  throws `AuthorizationDeniedException` *after* the security filter chain, so
  `JwtAuthenticationEntryPoint` (which returns 401) never sees it; it hits the catch-all
  `@ExceptionHandler(Exception.class)` in `GlobalExceptionHandler` → **500**. (The existing
  handler catches the app's *own* `AccessDeniedException`, a different class.)
- **Secondary latent bug:** the frontend refresh read `refreshResponse.data` instead of
  `.data.data` (every response is wrapped in the `ApiResponse<T>` envelope), so even a triggered
  refresh would have stored `undefined`.
- **Decisive evidence:** nginx access log (`/auth/me` 500, zero `/auth/refresh`) + backend log
  (`AuthorizationDeniedException` → "Unexpected error" → 500). The Docker logs settled it after
  static reading (and two Explore subagents) pointed only at the 30s value.

## What shipped (design)

The 500 is fixed by making `/auth/me` require auth **at the URL level** (→ 401 via the entry
point), **not** by touching `GlobalExceptionHandler`. On top of that, a full token-lifecycle
hardening (user-approved bundle):

- **Refresh token → httpOnly cookie** `refresh_token` (HttpOnly, SameSite=Strict, Path=/api/auth,
  Max-Age = refresh-exp; `Secure` configurable via `AUTH_REFRESH_COOKIE_SECURE`, default **false**
  for local HTTP). No longer in the response body (`@JsonInclude(NON_NULL)` omits it) or in JS.
- **Access token in memory only** (ApiClient field), never `localStorage`. Client uses
  `withCredentials: true`.
- **Silent refresh on load** (`bootstrap()` via `AuthProvider`) + **proactive refresh** ~10s before
  expiry (5s floor).
- **Refresh-token rotation + reuse/theft detection**, done in a single **atomic Lua `EVAL`**:
  revoke the old jti and record its `rotatedTo` replacement together; a concurrent refresh (two
  tabs sharing the cookie) gets the same rotated token within a **60s grace**; a stale replay after
  grace → theft → revoke the whole family (`sessionsInvalidBefore:{email}`, 7-day TTL).
- **Auth-layer hardening:** URL-level `.authenticated()` for `/auth/me`; `/auth/logout` no longer
  requires a valid access token (reads the refresh cookie, revokes, clears it); JWT
  `clockSkewSeconds(60)`; interceptor sets `_retry` on queued retries; family-revocation check
  generalized in `JwtAuthenticationFilter` (`pwdChangedAt` + `sessionsInvalidBefore`).
- **Redirect decoupling (the review's critical fix):** `refreshAccessToken()` no longer hard-
  redirects. On failure it `clearSession()`s and fires an `onAuthFailure` callback → `AuthProvider`
  sets `status='unauthenticated'` → `ProtectedRoute` redirects via router `<Navigate>` (public
  pages render; no `/login` reload loop). A hard `window.location` redirect lives only in the
  explicit `authService.logout()`.

## Flow

```
login / google / verify → backend sets refresh_token cookie, returns access token in body
                         → ApiClient.setSession (memory + proactive timer)
app load    → AuthProvider.bootstrap → POST /auth/refresh (cookie) → memory token | unauthenticated
on 401/timer → POST /auth/refresh (cookie) → rotate (atomic Lua) → new access + rotated cookie
logout       → POST /auth/logout (cookie) → revoke + clear cookie → clearSession + redirect
```

## Current state of the code

Builds clean; **not run end-to-end** (needs the Docker stack):
- Backend `./mvnw -DskipTests compile` → **BUILD SUCCESS** (Java 21 text-block Lua script + `RedisScript.of`).
- Frontend `npm run build` → **OK**. `npm run lint` shows only **pre-existing** errors
  (Profile `any`, AccountSettings unused `e`, ScheduleMeetingModal `watch`, the pre-existing `_p0`
  param) — none in the auth code.
- **Schema:** no DB changes — revocation/rotation/family state is Redis-only
  (`revoked:jti:*`, `rotatedTo:*`, `sessionsInvalidBefore:*`, existing `pwdChangedAt:*`).

### Files created
- Frontend: `contexts/AuthProvider.tsx` — `AuthProvider` + `useAuth`; runs `bootstrap()`, registers
  `onAuthFailure`, exposes `status: loading|authenticated|unauthenticated` + `user`.

### Files modified
- Backend
  - `config/SecurityConfig.java` — `.requestMatchers(GET, "/api/auth/me").authenticated()` (URL-level 401)
  - `controller/AuthController.java` — `buildRefreshCookie(...)`; set cookie on login/verify/google,
    read cookie on refresh (`@CookieValue`), clear cookie on logout; `@PreAuthorize` removed from logout
  - `service/AuthService.java` — `refreshToken(String)`; rotation + **atomic Lua** reuse detection
    (`ROTATE_REFRESH_TOKEN_SCRIPT`, `REFRESH_ROTATION_GRACE_SECONDS`); family-revocation stamp
  - `security/JwtAuthenticationFilter.java` — `isTokenFamilyRevoked` (pwdChangedAt + sessionsInvalidBefore)
  - `security/JwtTokenProvider.java` — `clockSkewSeconds(60)` on both parsers
  - `dto/auth/LoginResponse.java` — `@JsonInclude(NON_NULL)` (drop the nulled refreshToken from JSON)
  - `resources/application.yml` — `app.auth.refresh-cookie.secure`
  - **deleted** `dto/auth/RefreshTokenRequest.java` (refresh is cookie-based now)
- `.env.example` — `AUTH_REFRESH_COOKIE_SECURE=false`
- Frontend
  - `services/api.ts` — in-memory access token, `withCredentials`, single-flight `refreshAccessToken`
    (IIFE, no async Promise-executor), proactive timer, `bootstrap()`, `onAuthFailure`; removed all
    localStorage token use + the dead `failedQueue`/`processQueue` + the dead `logout()`
  - `services/auth.service.ts` — `setSession`/`clearSession`, no localStorage
  - `contexts/AppProvider.tsx` — wraps `AuthProvider`
  - `components/ProtectedRoute.tsx` — consumes `useAuth().status` (no per-mount `/auth/me` call)
  - `pages/{JoinMeeting,MeetingRoom,main/HomeLayout}` — read token via `apiClient.getAccessToken()`
  - `types/auth.types.ts` — `refreshToken?` optional
- **Incidental / unrelated:** `test/.../EmailVerificationServiceTest.java` — formatting only
  (removed a `@SuppressWarnings`, reflowed a lambda); not part of this work.

## Review outcome (2 rounds) — all findings fixed

- **C1 (critical):** bootstrap/proactive refresh force-redirected to `/login` on *any* failure →
  logged-out visitors bounced off public pages + `/login` reload loop. Fixed via the redirect
  decoupling above.
- **M1:** rotation was a non-atomic check-then-set → could double-rotate or misread a concurrent
  refresh as theft. Fixed with the atomic Lua `EVAL`.
- **M2/M3:** removed dead `failedQueue`/`processQueue`; de-async'd the Promise executor.
- **L1** (sessionsInvalidBefore TTL 7d), **L4** (one cookie builder), **L5/L7** (lint + 5s timer
  floor), **R2** (removed dead `apiClient.logout()`), cosmetics (AuthController whitespace + EOF newline).

## Caveats / not done

- **NOT verified at runtime.** Compile-only. Needs a Docker rebuild + browser test (below).
- The atomic Lua rotation uses two keys (`revoked:jti:*`, `rotatedTo:*`) — fine on the single Redis
  instance; **if you ever move to Redis Cluster** they need a shared hash tag to avoid CROSSSLOT.
- Access-token lifetime is intentionally **30s** for testing; raise `JWT_EXPIRATION_MS` for prod and
  fix the misleading `# 1 hour` comment at `application.yml:150`.
- `GlobalExceptionHandler` still maps any *other* stray `AuthorizationDeniedException` to 500 (not
  hit in the auth flow now that `/auth/me` is URL-authenticated) — optional future hardening.
- Deliberately **not** selected: rate-limit on `/auth/refresh`; multi-tab refresh coordination via
  BroadcastChannel.

## Next step

1. **Run the E2E** (rebuild required — Docker serves baked images, source edits don't apply until rebuilt):
   ```bash
   docker compose up -d --build backend frontend   # AUTH_REFRESH_COOKIE_SECURE=false for local HTTP
   ```
   Hard-refresh (Ctrl+F5), then verify:
   - Logged-out: `/`, `/login`, `/register` render — **no** redirect / reload loop.
   - Login (Google + email) → response `Set-Cookie: refresh_token=…; HttpOnly`; DevTools → Application
     shows **no** tokens in localStorage.
   - Sit ~20s → one **proactive** `POST /auth/refresh` 200 (`Token refreshed`); reload → one bootstrap
     refresh, still logged in.
   - **Two tabs reload simultaneously, repeatedly** → no spurious logout (validates atomic rotation).
   - Logout → cookie cleared (Max-Age=0), redirect to `/login`.
   - **Theft check:** capture a refresh cookie, let it rotate past the 60s grace, replay via curl →
     401 + all sessions for that user invalidated.
2. Commit — **user-driven** (do not commit unprompted).
