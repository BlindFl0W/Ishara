# API Endpoints

All endpoints are prefixed with `/api/`. Responses are wrapped in `ApiResponse<T>` envelope unless noted otherwise.

---

## Authentication (`/api/auth`)

| Method | Path | Auth | Request Body | Response Data | Notes |
|--------|------|------|-------------|---------------|-------|
| `POST` | `/auth/register` | ❌ | `UserRegistrationRequest` | `LoginResponse` | Returns 201. Auto-logs in after registration. |
| `POST` | `/auth/login` | ❌ | `LoginRequest` | `LoginResponse` | Returns access + refresh tokens. |
| `POST` | `/auth/refresh` | ❌ | `RefreshTokenRequest` | `LoginResponse` | Issues new access + refresh tokens. |
| `POST` | `/auth/logout` | ✅ | — | `void` | Server-side cleanup. |
| `GET` | `/auth/me` | ✅ | — | `UserResponse` | Returns current authenticated user. |

### DTOs

**`UserRegistrationRequest`**:
```json
{
  "username": "string (3-100 chars, required)",
  "email": "string (valid email, required)",
  "password": "string (8-100 chars, required, write-only)",
  "preferredSignLanguageCode": "string (optional, e.g. 'ArSL')",
  "preferredCaptionLanguageCode": "string (optional, e.g. 'AR')"
}
```

**`LoginRequest`**:
```json
{
  "email": "string (required)",
  "password": "string (required, write-only)"
}
```

**`LoginResponse`**:
```json
{
  "accessToken": "string",
  "refreshToken": "string",
  "tokenType": "Bearer",
  "expiresIn": 86400000,
  "user": { /* UserResponse */ }
}
```

**`RefreshTokenRequest`**:
```json
{
  "refreshToken": "string (required)"
}
```

---

## Users (`/api/users`)

All endpoints require authentication.

| Method | Path | Auth | Request Body | Response Data | Notes |
|--------|------|------|-------------|---------------|-------|
| `GET` | `/users/{id}` | ✅ | — | `UserResponse` | Get user by ID. |
| `PUT` | `/users/{id}` | ✅ | `UserUpdateRequest` | `UserResponse` | Can only update own profile. |
| `PATCH` | `/users/{id}/password` | ✅ | `ChangePasswordRequest` | `void` | Can only change own password. |
| `DELETE` | `/users/{id}` | ✅ | — | `void` | Delete user account. |
| `GET` | `/users/search?keyword=...` | ✅ | — | `List<UserSummaryResponse>` | Search by username or email. |

### DTOs

**`UserResponse`**:
```json
{
  "id": 1,
  "username": "string",
  "email": "string",
  "preferredSignLanguage": { "code": "ArSL", "name": "Arabic Sign Language", "type": "SIGN" },
  "preferredCaptionLanguage": { "code": "AR", "name": "Arabic", "type": "SPOKEN" },
  "createdAt": "2026-05-31T07:00:00Z",
  "updatedAt": "2026-05-31T07:00:00Z"
}
```

**`UserUpdateRequest`**:
```json
{
  "username": "string (3-50 chars, optional)",
  "email": "string (valid email, optional)",
  "preferredSignLanguageCode": "string (optional)",
  "preferredCaptionLanguageCode": "string (optional)"
}
```

**`ChangePasswordRequest`**:
```json
{
  "currentPassword": "string (required, write-only)",
  "newPassword": "string (8-100 chars, required, write-only)"
}
```

---

## Meetings (`/api/meetings`)

All endpoints require authentication (`@PreAuthorize("isAuthenticated()")`).

| Method | Path | Auth | Request Body | Response Data | Notes |
|--------|------|------|-------------|---------------|-------|
| `POST` | `/meetings/instant` | ✅ | `CreateInstantMeetingRequest` | `MeetingCreatedResponse` | Returns 201. Creates + auto-starts. |
| `POST` | `/meetings/scheduled` | ✅ | `CreateScheduledMeetingRequest` | `MeetingCreatedResponse` | Returns 201. Status = SCHEDULED. |
| `POST` | `/meetings/{code}/start` | ✅ | — | `void` | Transitions SCHEDULED → ACTIVE. Host only. |
| `POST` | `/meetings/{code}/end` | ✅ | — | `void` | Transitions to ENDED. Host only. |
| `GET` | `/meetings/{code}` | ✅ | — | `MeetingDetailResponse` | Full meeting detail with participants, chat, etc. |
| `GET` | `/meetings/{code}/participants` | ✅ | — | `List<MeetingParticipantResponse>` | Active participants only (leftAt = null). |
| `GET` | `/meetings/{code}/chat` | ✅ | — | `List<ChatMessageResponse>` | Full chat history. |
| `GET` | `/meetings/my` | ✅ | — | `List<MeetingResponse>` | Meetings hosted by current user. |
| `GET` | `/meetings/ice-servers` | ✅ | — | `List<IceServerConfig>` | ICE/STUN/TURN server config for WebRTC. |
| `POST` | `/meetings/{code}/participants/{userId}/admit` | ✅ | `AdmitParticipantRequest` | `void` | Admit or deny from waiting room. Host only. |
| `DELETE`| `/meetings/{code}/participants/{userId}/kick` | ✅ | — | `void` | Kick participant. Host only. |
| `POST` | `/meetings/{code}/participants/{userId}/mute` | ✅ | `MuteParticipantRequest` | `void` | Mute participant track. Host only. |
| `PUT` | `/meetings/{code}/spotlight/{identity}` | ✅ | — | `void` | Spotlight participant. Host only. |
| `DELETE`| `/meetings/{code}/spotlight` | ✅ | — | `void` | Clear spotlight. Host only. |

### DTOs

**`CreateInstantMeetingRequest`**:
```json
{
  "title": "string (optional, defaults to '{username}'s Meeting')",
  "description": "string (optional)",
  "settings": { /* MeetingSettings, all optional */ }
}
```

**`CreateScheduledMeetingRequest`**:
```json
{
  "title": "string (required)",
  "description": "string (optional)",
  "scheduledStartTime": "ISO-8601 datetime (required)",
  "scheduledEndTime": "ISO-8601 datetime (required)",
  "settings": { /* MeetingSettings, all optional */ }
}
```

**`MeetingSettings`**:
```json
{
  "waitingRoomEnabled": false,
  "muteOnJoin": false,
  "chatEnabled": true,
  "screenShareEnabled": true,
  "maxParticipants": 10
}
```

**`MeetingCreatedResponse`**:
```json
{
  "meetingId": 1,
  "meetingCode": "abc-defg-hij",
  "title": "string",
  "hostName": "string",
  "type": "INSTANT | SCHEDULED",
  "scheduledStartTime": "ISO-8601 | null",
  "joinUrl": "/join/abc-defg-hij",
  "settings": { /* MeetingSettings */ }
}
```

**`MeetingDetailResponse`**: Full meeting object with nested `participants[]`, `recordings[]`, `summaries[]`, `chatMessages[]`.

**`AdmitParticipantRequest`**:
```json
{
  "admit": "boolean (required)"
}
```

**`MuteParticipantRequest`**:
```json
{
  "trackSid": "string (required)",
  "muted": "boolean (required)"
}
```

---

## LiveKit (`/api/livekit`)

Client endpoints require authentication. Webhooks require a valid LiveKit signature.

| Method | Path | Auth | Request Body | Response Data | Notes |
|--------|------|------|-------------|---------------|-------|
| `GET` | `/livekit/token?meetingCode=...` | ✅ | — | `LiveKitTokenResponse` | Returns access token and WS URL. Handles waiting room gating. |
| `POST` | `/livekit/webhook` | ❌ | `application/webhook+json` | `void` | Webhook endpoint for LiveKit Server. Not for clients. |

### DTOs

**`LiveKitTokenResponse`**:
```json
{
  "token": "string (signed JWT)",
  "url": "string (WebSocket URL)",
  "status": "WAITING | JOINED",
  "isHost": "boolean"
}
```

---

## Translations (`/api/translations`)

| Method | Path | Auth | Request Body | Response Data | Notes |
|--------|------|------|-------------|---------------|-------|
| `POST` | `/translations` | ✅ | `multipart/form-data` | `TranslationResponse` | Upload video + start async translation. |
| `GET` | `/translations/{id}` | ✅ | — | `TranslationResponse` | Poll translation status. |
| `GET` | `/translations/history` | ✅ | — | `PageResponse<TranslationResponse>` | Paginated history. Query params below. |
| `POST` | `/translations/{id}/retry` | ✅ | — | `TranslationResponse` | Retry a FAILED translation. |
| `DELETE` | `/translations/{id}` | ✅ | — | `void` | Delete translation + video from MinIO. |

### Upload Form Fields
| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `video` | `MultipartFile` | ✅ | Max 500MB. Validated by Tika for MIME type. |
| `sourceLanguage` | `String` | ✅ | Language code (e.g., `ArSL`). |
| `targetLanguage` | `String` | ✅ | Language code (e.g., `AR`). |
| `videoTitle` | `String` | ❌ | Max 255 chars. HTML tags stripped. |

### History Query Params
| Param | Default | Notes |
|-------|---------|-------|
| `page` | `0` | Zero-indexed page number. |
| `size` | `10` | Page size. |
| `status` | — | Filter: `PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`. |
| `sortBy` | `createdAt` | Sort field. |
| `sortDir` | `desc` | `asc` or `desc`. |

### DTOs

**`TranslationResponse`**:
```json
{
  "translationId": 1,
  "status": "COMPLETED",
  "translatedText": "مرحبا",
  "glosses": ["HELLO"],
  "sourceLanguageName": "Arabic Sign Language",
  "sourceLanguageCode": "ArSL",
  "targetLanguageName": "Arabic",
  "targetLanguageCode": "AR",
  "videoTitle": "greeting_video",
  "createdAt": "2026-05-31T07:00:00Z",
  "errorMessage": null
}
```

### Internal Callback (For Python Worker)

Exposed for the Python Celery worker to submit translation results back to Spring Boot.

| Method | Path | Auth | Request Body | Response Data | Notes |
|--------|------|------|-------------|---------------|-------|
| `POST` | `/internal/translations/{id}/complete` | Header: `X-Worker-Secret` | `TranslationCallback` | `ApiResponse<Void>` | Processes callback status, updates DB, and dispatches WebSocket notification. |

**`TranslationCallback`**:
```json
{
  "status": "COMPLETED | FAILED",
  "translatedText": "string (optional, predicted Arabic sentence)",
  "glosses": ["string (optional, predicted gloss sequence)"],
  "errorMessage": "string (optional, present if status is FAILED)"
}
```

---

## Languages (`/api/languages`)

No authentication required.

| Method | Path | Auth | Response Data | Notes |
|--------|------|------|---------------|-------|
| `GET` | `/languages` | ❌ | `List<LanguageDto>` | All languages. |
| `GET` | `/languages/sign` | ❌ | `List<LanguageDto>` | Sign languages only. |
| `GET` | `/languages/spoken` | ❌ | `List<LanguageDto>` | Spoken languages only. |
| `GET` | `/languages/{code}` | ❌ | `LanguageDto` | Single language by code. |

**`LanguageDto`**:
```json
{
  "code": "ArSL",
  "name": "Arabic Sign Language",
  "type": "SIGN"
}
```

---

## WebSocket / STOMP Destinations

### Client → Server (sends)

| Destination | Payload | Purpose |
|------------|---------|---------|
| `/app/meeting/{code}/join` | — (empty body) | Join a meeting room |
| `/app/meeting/{code}/leave` | — | Leave the meeting |
| `/app/meeting/{code}/signal` | `SignalMessage` | Relay WebRTC signal to target peer |
| `/app/meeting/{code}/chat` | `ChatMessageRequest` | Send a chat message |
| `/app/meeting/{code}/media-state` | `MediaStateMessage` | Update mic/cam/screen state |
| `/app/meeting/{code}/hand-raise` | — | Toggle hand raise |

### Server → Client (subscriptions)

| Destination | Payload | Purpose |
|------------|---------|---------|
| `/topic/meeting/{code}/events` | `MeetingEventMessage` | Broadcast: join, leave, media state, hand raise, screen share |
| `/topic/meeting/{code}/chat` | `ChatMessageResponse` | Broadcast: new chat messages |
| `/user/queue/meeting/signal` | `SignalMessage` | Private: WebRTC signals (offer/answer/ICE) |
| `/user/queue/errors` | `{ error, timestamp }` | Private: error messages |

### STOMP Message Types

**`SignalMessage`**:
```json
{
  "type": "OFFER | ANSWER | ICE_CANDIDATE",
  "targetUserId": 2,
  "payload": { /* RTCSessionDescription or RTCIceCandidate */ },
  "senderUserId": 1
}
```

**`MeetingEventMessage`**:
```json
{
  "type": "PARTICIPANT_JOINED",
  "userId": 1,
  "username": "john",
  "data": { /* MeetingParticipantResponse or null */ },
  "timestamp": "2026-05-31T07:00:00Z"
}
```

**`MediaStateMessage`**:
```json
{
  "audioEnabled": true,
  "videoEnabled": false,
  "screenSharing": null
}
```

---

## Error Response Format

All errors follow this structure:

```json
{
  "timestamp": "2026-05-31T07:00:00Z",
  "status": 404,
  "error": "Not Found",
  "message": "Meeting not found: xyz-code",
  "path": "/api/meetings/xyz-code"
}
```

Validation errors include:
```json
{
  "validationErrors": [
    { "field": "email", "message": "Email should be valid", "rejectedValue": "not-an-email" }
  ]
}
```

### HTTP Status Codes Used

| Status | Exception | When |
|--------|-----------|------|
| 400 | Validation errors, `InvalidFileException` | Bad request data |
| 401 | `UnauthorizedException`, `InvalidCredentialsException` | Auth failure |
| 403 | `AccessDeniedException` | Ownership violation |
| 404 | `ResourceNotFoundException` | Entity not found |
| 409 | `DuplicateResourceException` | Email already registered |
| 500 | Unhandled exceptions | Server error |
