# Authentication

> Ishara — AI-powered sign-language / speech translation platform
> Backend: Spring Boot 4 (Java 21) · Frontend: React 19 + TypeScript · Session store: Redis

This chapter documents the authentication subsystem of Ishara: the design philosophy,
the token model, the architecture of both supported sign-in methods (local email/password
and Google OAuth), and the end-to-end flows with sequence diagrams.

---

## Table of contents

1. [Overview of the authentication approach](#1-overview-of-the-authentication-approach)
2. [JSON Web Tokens, access tokens, and refresh tokens](#2-json-web-tokens-access-tokens-and-refresh-tokens)
3. [Authentication architecture](#3-authentication-architecture)
4. [Authentication flows & sequence diagrams](#4-authentication-flows--sequence-diagrams)
5. [Summary](#5-summary)

---

## 1. Overview of the authentication approach

Ishara uses **stateless, token-based authentication built on JSON Web Tokens (JWT)**. The server
holds no HTTP session; every protected request is authenticated solely from a signed token that the
client presents in the `Authorization` header. This is the natural fit for the platform's shape: a
single-page React application talking to a REST + WebSocket API, plus out-of-band workers (the
RabbitMQ translation consumer and the LiveKit caption agent) that must authenticate without a
browser session.

The system supports **two sign-in methods that converge on one identity model**:

| Method | Credential proven | First-factor verification |
|---|---|---|
| **Local** | email + password | one-time-code (OTP) email verification before first login |
| **Google OAuth** | Google ID token | delegated to Google (`email_verified` required) |

Whichever method is used, the backend ultimately issues **the same pair of Ishara-signed tokens**
(`LoginResponse`), so the rest of the API is identical regardless of how the user signed in.

Although the tokens are stateless, the design is deliberately **not "fire-and-forget."** A small
amount of security-critical state lives in **Redis** to give the system the controls that pure
stateless JWT normally lacks:

| Concern | Mechanism | Redis key |
|---|---|---|
| Logout / token revocation | per-token denylist (by `jti`) | `revoked:jti:{jti}` |
| Password-change invalidation | reject tokens issued before the change | `pwdChangedAt:{email}` |
| Brute-force on a single account | per-account login lockout | `login:fail:{email}`, `login:lock:{email}` |
| Brute-force across the surface | per-IP rate limiting | `rl:{bucket}:{ip}` |
| Email-ownership proof | hashed OTP with TTL + attempt cap | `otp:{email}`, `otp:cd:{email}` |
| Password reset | hashed OTP with TTL | `pwdreset:{email}`, `pwdreset:cd:{email}` |

> **Design principle — fail open on infrastructure, fail closed on identity.** The rate-limiter and
> lockout checks degrade gracefully if Redis is unreachable (they log and allow the request rather
> than locking everyone out), whereas token authentication itself remains strict.

**Supporting controls** layered on top of the core flow:

- **Password storage:** BCrypt with strength factor 12 (`BCryptPasswordEncoder(12)`).
- **Transport / browser:** CORS is configured centrally; the API is served behind an Nginx reverse
  proxy. (HTTP/2 is intentionally disabled because the plain-HTTP WebSocket upgrade is incompatible
  with it.)
- **Anti-automation:** every `/api/auth/**` endpoint carries a `@RateLimit` budget.

---

## 2. JSON Web Tokens, access tokens, and refresh tokens

### 2.1 What is a JWT?

A **JSON Web Token** is a compact, URL-safe, *digitally signed* statement about a subject. It has
three Base64URL-encoded parts joined by dots — `header.payload.signature`:

```
                    header                         payload                    signature
  eyJhbGciOiJIUzUxMiJ9 . eyJzdWIiOiJhbWVAeC5jb20iLCJqdGkiOiI…IiwiaWF0Ijo… . 3Fk2…q8w
  └── alg = HS512 ──┘   └── claims: sub, jti, iat, exp ──┘   └── HMAC-SHA512 over header.payload ┘
```

- **Header** — the signing algorithm. Ishara uses **HS512** (HMAC with SHA-512), a *symmetric*
  signature: the same secret key both signs and verifies.
- **Payload (claims)** — the data. Ishara sets:
  | Claim | Meaning | Example |
  |---|---|---|
  | `sub` | subject = the user's email (the login identity) | `ada@ishara.app` |
  | `jti` | unique token id (random UUID) — enables targeted revocation | `5c2e…a1` |
  | `iat` | issued-at timestamp — enables password-change invalidation | `1718900000` |
  | `exp` | expiry timestamp | `1718986400` |
  | `type` | present on refresh tokens only: `"refresh"` | `refresh` |
- **Signature** — `HMAC_SHA512(base64(header) + "." + base64(payload), secret)`. Because the secret
  (`JWT_SECRET`, a Base64-encoded key validated at startup) never leaves the server, a client cannot
  forge or tamper with a token: any change to the payload invalidates the signature.

The crucial property: **a JWT is self-contained and verifiable offline.** The server can trust a
token by re-computing the signature with its secret — no database lookup is required to know *who*
the caller is. This is exactly what makes "stateless" authentication possible.

### 2.2 Access tokens vs. refresh tokens

Ishara issues **two** tokens at sign-in, with different lifetimes and jobs:

| | Access token | Refresh token |
|---|---|---|
| **Purpose** | authorize each API/WebSocket call | obtain a fresh access token |
| **Lifetime** | **24 hours** (`jwt.expiration`) | **7 days** (`jwt.refresh-expiration`) |
| **Sent on** | every protected request (`Authorization: Bearer …`) | only to `POST /api/auth/refresh` |
| **Distinguishing claim** | — | `type = refresh` |
| **If stolen** | usable until it expires (short window) | can mint access tokens until it expires or is revoked |

Both are produced by the same `JwtTokenProvider.createToken(...)` and therefore both carry a `jti`
and `iat`, which is what lets logout and password-reset invalidate **either** kind.

### 2.3 Why this two-token approach?

The split is the standard resolution of a fundamental tension:

- **A long-lived access token is convenient but dangerous** — if leaked, it grants access for its
  whole lifetime, and a pure stateless token cannot be "cancelled."
- **A short-lived access token is safe but annoying** — the user would be forced to log in again
  every few minutes.

The **refresh token** breaks the deadlock:

1. The **access token is short-lived** (24 h), so the blast radius of a leak is bounded and the
   server can stay stateless for the *common* path (every normal API call needs zero DB/Redis
   identity lookups — just a signature check).
2. The **refresh token is long-lived** (7 d) but **rarely transmitted** (only to the single refresh
   endpoint), so its exposure surface is tiny, and the *one* place it is used is the natural choke
   point to apply revocation and password-change checks.
3. The user enjoys a **week-long "remember me"** experience while the system retains the ability to
   cut access quickly.

> **Ishara's refinement.** A pure JWT system cannot revoke a token before it expires. Ishara adds a
> **Redis denylist (`revoked:jti:`)** and an **issued-before-password-change stamp
> (`pwdChangedAt:`)**, both checked on the refresh endpoint *and* on every request by the
> authentication filter. The result is "stateless by default, revocable when it matters" — the
> performance of stateless JWT with the safety of server-side session control.

---

## 3. Authentication architecture

### 3.1 Component overview

```mermaid
flowchart TB
    subgraph Client["React SPA (browser)"]
        UI["Auth pages<br/>(Login / Register / VerifyEmail /<br/>Forgot / Reset)"]
        GBtn["GoogleSignInButton<br/>(@react-oauth/google)"]
        API["apiClient (axios)<br/>• attaches Bearer token<br/>• auto-refresh on 401<br/>• tokens in localStorage"]
        UI --> API
        GBtn --> API
    end

    subgraph Edge["Spring Security filter chain"]
        CORS["CORS filter"]
        JWTF["JwtAuthenticationFilter<br/>• verify signature + expiry<br/>• check revoked:jti<br/>• check pwdChangedAt<br/>• load UserDetails → SecurityContext"]
        RL["RateLimitInterceptor<br/>(@RateLimit on /api/auth/**)"]
    end

    subgraph App["Application layer"]
        AC["AuthController<br/>/api/auth/**"]
        AS["AuthService<br/>(login, register, verify, refresh,<br/>logout, forgot/reset, google)"]
        GTV["GoogleTokenVerifier"]
        EVS["EmailVerificationService"]
        PRS["PasswordResetService"]
        US["UserService / UserRepository"]
        JTP["JwtTokenProvider<br/>(HS512 sign/verify)"]
    end

    subgraph Infra["Infrastructure"]
        PG[("PostgreSQL<br/>users")]
        RD[("Redis<br/>OTP · revocation ·<br/>lockout · rate-limit ·<br/>pwdChangedAt")]
        MAIL["SMTP (Mailtrap)"]
        GOOG["Google Identity<br/>(token issuer + JWKS)"]
    end

    API -->|"HTTPS /api/**"| CORS --> RL --> JWTF --> AC
    GBtn -.->|"obtain Google ID token"| GOOG
    AC --> AS
    AS --> JTP
    AS --> GTV --> GOOG
    AS --> EVS --> MAIL
    AS --> PRS --> MAIL
    AS --> US --> PG
    AS --> RD
    JWTF --> RD
    EVS --> RD
    PRS --> RD
```

### 3.2 Request authentication (the stateless hot path)

Every request to a protected endpoint passes through `JwtAuthenticationFilter`
(a `OncePerRequestFilter` registered before Spring's `UsernamePasswordAuthenticationFilter`). The
HTTP handshake for `/api/auth/**` and WebSocket endpoints is `permitAll`; everything else requires a
populated `SecurityContext`.

```mermaid
flowchart TD
    A["Incoming request<br/>Authorization: Bearer &lt;token&gt;"] --> B{"Token present<br/>& signature/exp valid?"}
    B -- no --> Z["Leave SecurityContext empty<br/>→ 401 for protected routes"]
    B -- yes --> C{"jti in<br/>revoked:jti:* ?"}
    C -- yes --> Z2["Reject (revoked / logged out)"]
    C -- no --> D{"iat &lt; pwdChangedAt:{email} ?"}
    D -- yes --> Z3["Reject (issued before password change)"]
    D -- no --> E["Load UserDetails by email"]
    E --> F["Set Authentication in<br/>SecurityContextHolder"]
    F --> G["Controller handles request"]
```

> The two Redis checks (`revoked:jti`, `pwdChangedAt`) are what upgrade a plain stateless JWT into a
> revocable one. They cost one Redis read each and run only when a valid token is presented.

### 3.3 Identity model

A single `User` entity backs both sign-in methods:

- **Local user:** has a BCrypt `passwordHash`; `emailVerified` starts `false` and becomes `true`
  only after OTP verification. Login is hard-gated on `emailVerified`.
- **Google user:** has a `googleId`, `passwordHash = null`, and `emailVerified = true` from the
  start (Google already proved ownership). Account resolution is *by `googleId`, else link to an
  existing account with the same email, else create a new passwordless account* — so a user who
  first registered locally and later "Sign in with Google" lands on the **same** account.

### 3.4 Local authentication architecture

Local sign-up requires **proof of email ownership** before the account can be used:

- **Registration** creates an unverified user and triggers `EmailVerificationService`, which
  generates a 6-digit OTP, stores it **BCrypt-hashed** in Redis (`otp:{email}`, TTL 10 min, attempt
  counter), arms a 60-second resend cooldown (`otp:cd:{email}`), and emails the plain code.
- **Verification** checks the submitted code against the hash (max 5 attempts), flips
  `emailVerified = true`, and **auto-logs the user in** by issuing the standard token pair.
- **Login** authenticates the password via `DaoAuthenticationProvider`, enforces the
  `emailVerified` gate (`403` if not), and applies **per-account lockout**: failed attempts increment
  `login:fail:{email}`; after 5 within a 15-minute window the account is locked
  (`login:lock:{email}`) for 15 minutes; a successful login clears the counter.
- **Password reset** mirrors verification with its own namespace (`pwdreset:*`, 15-min OTP) and, on
  success, **stamps `pwdChangedAt:{email}`** so every token minted before the reset is rejected.

### 3.5 Google OAuth architecture

Ishara uses the **Google ID-token (OpenID Connect) model**, not the server-side authorization-code
exchange. The browser does the interactive part and hands the backend a *Google-signed ID token*:

1. The frontend `GoogleSignInButton` (`@react-oauth/google`) runs Google Identity Services, which
   returns a **Google ID token** (itself a JWT, signed by Google).
2. The frontend POSTs that token to `POST /api/auth/oauth/google`.
3. `GoogleTokenVerifier` validates it against Google's public keys (JWKS), checks the **audience**
   equals our `GOOGLE_CLIENT_ID`, the **issuer** is Google, and that **`email_verified` is true** —
   rejecting otherwise with `401`.
4. `UserService.findOrCreateGoogleUser` resolves/creates the local account (and best-effort ingests
   the Google avatar into MinIO).
5. The backend issues **its own** Ishara access + refresh tokens — identical to a local login.

> The backend never handles a Google password or OAuth client secret; it only *verifies* a token
> Google already issued. From step 5 onward, a Google session is indistinguishable from a local one.

---

## 4. Authentication flows & sequence diagrams

### 4.1 Local registration + email verification

```mermaid
sequenceDiagram
    actor U as User
    participant FE as React SPA
    participant AC as AuthController
    participant AS as AuthService
    participant US as UserService
    participant EVS as EmailVerificationService
    participant RD as Redis
    participant DB as PostgreSQL
    participant SMTP as Email (SMTP)

    U->>FE: Fill registration form
    FE->>AC: POST /api/auth/register
    AC->>AS: register(request)
    AS->>US: create unverified user (BCrypt password)
    US->>DB: INSERT user (emailVerified = false)
    AS->>EVS: sendCodeFor(user)
    EVS->>EVS: generate 6-digit OTP
    EVS->>RD: SET otp:{email} = BCrypt(code), TTL 10m<br/>SET otp:cd:{email}, TTL 60s
    EVS->>SMTP: email the plain code
    AS-->>FE: 201 { email, resendInSeconds }
    FE->>U: Navigate to "Verify email" screen

    U->>FE: Enter the 6-digit code
    FE->>AC: POST /api/auth/verify-email
    AC->>AS: verifyEmail(request)
    AS->>EVS: verifyCode(user, code)
    EVS->>RD: GET otp:{email}, check attempts
    EVS->>EVS: BCrypt.matches(code, hash)?
    alt code valid
        EVS->>DB: emailVerified = true
        EVS->>RD: DEL otp:{email}
        AS->>AS: issue access + refresh tokens (auto-login)
        AS-->>FE: 200 LoginResponse (tokens + user)
        FE->>U: Logged in → /home
    else invalid / expired / too many attempts
        EVS-->>FE: 400 (generic error)
    end
```

### 4.2 Local login (with lockout)

```mermaid
sequenceDiagram
    actor U as User
    participant FE as React SPA
    participant RL as RateLimitInterceptor
    participant AC as AuthController
    participant AS as AuthService
    participant AM as AuthenticationManager<br/>(BCrypt)
    participant RD as Redis
    participant DB as PostgreSQL

    U->>FE: Enter email + password
    FE->>RL: POST /api/auth/login
    RL->>RD: INCR rl:login:{ip} (per-IP budget)
    alt over IP budget
        RL-->>FE: 429 + Retry-After
    else within budget
        RL->>AC: forward
        AC->>AS: login(request)
        AS->>RD: EXISTS login:lock:{email}?
        alt account locked
            AS-->>FE: 429 "Account temporarily locked" + Retry-After
        else not locked
            AS->>AM: authenticate(email, password)
            alt bad credentials
                AS->>RD: INCR login:fail:{email}<br/>(lock after 5 / 15-min window)
                AS-->>FE: 401 "Invalid email or password"
            else authenticated
                AS->>DB: load user
                alt email not verified
                    AS-->>FE: 403 "Please verify your email"
                else verified
                    AS->>RD: DEL login:fail:{email}
                    AS->>AS: issue access + refresh tokens
                    AS-->>FE: 200 LoginResponse
                    FE->>FE: store tokens in localStorage
                    FE->>U: → /home
                end
            end
        end
    end
```

### 4.3 Authenticated request + transparent token refresh

The frontend `apiClient` attaches the access token to every call and, on a `401`, transparently
refreshes **once** (single-flight: concurrent 401s queue behind one refresh) before retrying.

```mermaid
sequenceDiagram
    participant FE as apiClient (axios)
    participant API as Protected API
    participant AS as AuthService
    participant RD as Redis

    FE->>API: GET /api/... (Bearer access token)
    alt access token valid
        API-->>FE: 200 data
    else access token expired → 401
        API-->>FE: 401
        FE->>AS: POST /api/auth/refresh { refreshToken }
        AS->>AS: verify refresh token signature + expiry
        AS->>RD: revoked:jti:{jti}? · iat < pwdChangedAt:{email}?
        alt refresh token rejected
            AS-->>FE: 401 → clear tokens → redirect /login
        else refresh token valid
            AS->>AS: mint new access token (same refresh token)
            AS-->>FE: 200 { new access token }
            FE->>API: retry original request with new token
            API-->>FE: 200 data
        end
    end
```

### 4.4 Logout (token revocation)

```mermaid
sequenceDiagram
    actor U as User
    participant FE as React SPA
    participant AC as AuthController
    participant AS as AuthService
    participant RD as Redis

    U->>FE: Click "Log out"
    FE->>AC: POST /api/auth/logout (Bearer access&#59; body: refreshToken)
    AC->>AS: logout(accessToken, refreshToken)
    AS->>RD: SET revoked:jti&#58;&#123;access jti&#125; TTL = remaining life
    AS->>RD: SET revoked:jti&#58;&#123;refresh jti&#125; TTL = remaining life
    AS-->>FE: 200
    FE->>FE: remove tokens from localStorage → /login
```

> Both tokens are denylisted by `jti` with a TTL equal to their *remaining* lifetime, so the keys
> self-expire exactly when the tokens would have anyway — the denylist never grows unbounded.

### 4.5 Google OAuth sign-in

```mermaid
sequenceDiagram
    actor U as User
    participant FE as GoogleSignInButton
    participant G as Google Identity
    participant AC as AuthController
    participant AS as AuthService
    participant GTV as GoogleTokenVerifier
    participant US as UserService
    participant DB as PostgreSQL

    U->>FE: Click "Continue with Google"
    FE->>G: Interactive consent
    G-->>FE: Google ID token (JWT signed by Google)
    FE->>AC: POST /api/auth/oauth/google { idToken }
    AC->>AS: authenticateWithGoogle(request)
    AS->>GTV: verify(idToken)
    GTV->>G: validate signature against Google JWKS
    GTV->>GTV: check audience = GOOGLE_CLIENT_ID,<br/>issuer = Google, email_verified = true
    alt token invalid / email unverified
        GTV-->>FE: 401
    else token valid
        GTV-->>AS: payload (email, sub, name, picture)
        AS->>US: findOrCreateGoogleUser(...)
        US->>DB: find by googleId → else link by email → else create<br/>(passwordHash = null, emailVerified = true)
        AS->>AS: issue Ishara access + refresh tokens
        AS-->>FE: 200 LoginResponse (same shape as local login)
        FE->>U: → /home
    end
```

### 4.6 Password reset (forgot password)

```mermaid
sequenceDiagram
    actor U as User
    participant FE as React SPA
    participant AC as AuthController
    participant AS as AuthService
    participant US as UserService
    participant PRS as PasswordResetService
    participant RD as Redis
    participant SMTP as Email (SMTP)

    U->>FE: Enter email on "Forgot password"
    FE->>AC: POST /api/auth/forgot-password
    AC->>AS: forgotPassword(request)
    AS->>US: findOptionalByEmail(email)
    alt no account
        AS-->>FE: 404 "No account found with this email"
        FE->>U: show error, stay on page
    else account exists
        AS->>PRS: sendResetCodeFor(user)
        PRS->>RD: SET pwdreset:{email} = BCrypt(code), TTL 15m<br/>SET pwdreset:cd:{email}, TTL 60s
        PRS->>SMTP: email reset code
        AS-->>FE: 200 { resendInSeconds }
        FE->>U: Navigate to "Reset password"

        U->>FE: Enter code + new password
        FE->>AC: POST /api/auth/reset-password
        AC->>AS: resetPassword(request)
        AS->>PRS: resetPassword(user, code, newPassword)
        PRS->>PRS: verify OTP (TTL / attempts / BCrypt match)
        alt code valid
            PRS->>RD: SET pwdChangedAt:{email} = now (TTL = refresh life)
            PRS->>RD: DEL pwdreset:{email}
            PRS->>US: save BCrypt(newPassword), emailVerified = true
            AS-->>FE: 200
            FE->>U: → /login (all old sessions now invalid)
        else invalid / expired
            PRS-->>FE: 400 (generic)
        end
    end
```

> After a reset, the `pwdChangedAt:{email}` stamp causes `JwtAuthenticationFilter` and the refresh
> endpoint to reject **every** previously issued token (any `iat` earlier than the stamp) — so a
> password reset forcibly logs out all existing sessions, which is exactly the behavior expected of
> an account-recovery flow.

---

## 5. Summary

Ishara's authentication is a **stateless JWT core hardened with a thin layer of Redis-backed
session control**:

- **Two sign-in methods, one identity.** Local email/password (with OTP email verification) and
  Google OAuth (ID-token verification) both converge on the same `User` model and emit the same
  Ishara-signed token pair, so the rest of the API is authentication-method agnostic.
- **Two tokens, complementary roles.** A short-lived **access token** (24 h) authorizes every call
  with nothing more than an offline HS512 signature check, while a long-lived but rarely transmitted
  **refresh token** (7 d) gives a smooth "stay logged in" experience and serves as the single choke
  point for revocation checks.
- **Stateless performance, stateful safety.** The `jti` and `iat` claims, combined with the
  `revoked:jti:` denylist and the `pwdChangedAt:` stamp, restore the two things pure stateless JWT
  lacks: **immediate logout/revocation** and **invalidate-everything-on-password-change** — checked
  both on the refresh endpoint and on every protected request.
- **Defense in depth around the credentials.** BCrypt(12) password hashing, per-account login
  lockout, per-IP rate limiting, OTP codes stored only as salted hashes with TTLs and attempt caps,
  and delegated email-ownership proof for Google accounts.
- **Graceful degradation.** Identity verification stays strict, but the auxiliary Redis controls
  (rate limit, lockout) fail open so an infrastructure hiccup cannot lock out the entire user base.

The net result is an architecture that is **cheap on the common path** (most requests need only a
signature verification), **safe on the dangerous paths** (revocation and password-change
invalidation are real, not best-effort), and **uniform** across very different sign-in methods.

---

### Reference — key source files

| Concern | File |
|---|---|
| Token creation / parsing (HS512, `jti`, `iat`) | `security/JwtTokenProvider.java` |
| Per-request authentication + Redis checks | `security/JwtAuthenticationFilter.java` |
| Security rules, CORS, BCrypt, stateless session | `config/SecurityConfig.java` |
| Endpoints + per-endpoint rate-limit budgets | `controller/AuthController.java` |
| Login, register, refresh, logout, reset, Google | `service/AuthService.java` |
| Google ID-token verification | `security/GoogleTokenVerifier.java` |
| Find/link/create the Google-backed account | `service/UserService.java#findOrCreateGoogleUser` |
| Email-ownership OTP | `service/email/EmailVerificationService.java` |
| Password-reset OTP + `pwdChangedAt` stamp | `service/email/PasswordResetService.java` |
| Per-IP rate limiting | `security/ratelimit/RateLimitInterceptor.java` |
| Frontend token handling + auto-refresh | `frontend/.../services/api.ts` |
| Google sign-in button | `frontend/.../components/GoogleSignInButton.tsx` |
