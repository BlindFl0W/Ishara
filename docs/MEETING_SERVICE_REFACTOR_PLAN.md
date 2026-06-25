# MeetingService — Remediation & Refactor Plan

Derived from a full review of `service/MeetingService.java` and its callers
(`MeetingController`, `MeetingSignalingController`, `LiveKitWebhookController`,
`MeetingParticipantRepository`, `GlobalExceptionHandler`, and the `Meetings.tsx`
host-start flow).

Work is grouped into four phases by priority. Phase 1 items are small, isolated,
and clearly bugs — do them first. Phase 4 is the larger structural refactor and
should land last so the earlier fixes don't churn.

| Phase | Theme | Risk | Rough effort |
|-------|-------|------|--------------|
| 1 | Correctness bugs | Low | ~2–3 h |
| 2 | Efficiency & robustness | Medium | ~3–4 h |
| 3 | DRY / duplication | Low | ~2 h |
| 4 | SOLID / structural split | Medium | ~1 day |

---

## Implementation status (2026-06-14)

- **Phase 1 — DONE** (§1.1–§1.5). See per-section notes below.
- **Phase 2 — DONE** (§2.1–§2.7) with these implementation notes:
  - §2.1 `accessType` is now a column on `Meeting` (default `"admit_first"`),
    persisted by `updateRoomMetadata` and read by `requiresAdmission` — no LiveKit
    call on the join path. `LiveKitService.getRoomMetadata` is left in place but is
    now unused by the join flow.
  - §2.4 implemented as chosen: a Postgres partial unique index in a new
    `src/main/resources/schema.sql` (`uq_active_participant ... WHERE left_at IS NULL`,
    applied via `spring.sql.init.mode=always`), plus a new
    `ActiveParticipantRegistrar` that inserts in `REQUIRES_NEW` + `saveAndFlush` so the
    violation surfaces cleanly and `joinMeeting` catches it as an idempotent re-join.
    *Caveat:* if duplicate active rows already exist, index creation fails at startup
    until they're cleaned up.
  - §2.6 implemented: instant host token now carries language metadata and
    `InstantMeetingCreatedResponse` gained `signLanguageCode`/`captionLanguageCode`.
- **Phase 3 — DONE** (§3.1–§3.5), except the §3.3 base-builder seed was intentionally
  skipped (only `resolveTitle` was extracted — folding the three `Meeting.builder()`
  calls into a shared seed hurt readability for little gain).
- **Phase 4 — PENDING** (structural split + teardown ownership).

---

## Phase 1 — Correctness bugs

### 1.1 `BadRequestException` / `IllegalStateException` return HTTP 500 instead of 4xx

**Status: DONE.** `GlobalExceptionHandler` now has `@ExceptionHandler(BadRequestException)`
→ 400 and `@ExceptionHandler(IllegalStateException)` → 409, and `admitParticipant`
already throws `BadRequestException` for the non-PENDING case. (The 409 handler's
`error` label was also corrected to `"Conflict"`.)

**Where:** `startScheduledMeeting` (`:193`), `cancelMeeting` (`:212`),
`admitParticipant` (`:574`); `GlobalExceptionHandler`.

**Problem:** `GlobalExceptionHandler` has no handler for `BadRequestException` or
`IllegalStateException`. Its catch-all `@ExceptionHandler(Exception.class)` runs in
`ExceptionHandlerExceptionResolver`, which fires *before* the
`ResponseStatusExceptionResolver` that would honor the `@ResponseStatus(BAD_REQUEST)`
on `BadRequestException`. Result: "Meeting cannot be started/canceled in its current
state" and "Participant is not in PENDING state" all surface as `500 Internal Server
Error`, so the frontend can't distinguish a client error from a server crash.

**Fix:** Add explicit handlers and normalize the thrown type.

```java
// GlobalExceptionHandler.java
@ExceptionHandler(BadRequestException.class)
public ResponseEntity<ErrorResponse> handleBadRequest(BadRequestException ex, HttpServletRequest req) {
    return build(HttpStatus.BAD_REQUEST, "Bad Request", ex.getMessage(), req);
}

@ExceptionHandler(IllegalStateException.class)
public ResponseEntity<ErrorResponse> handleIllegalState(IllegalStateException ex, HttpServletRequest req) {
    return build(HttpStatus.CONFLICT, "Conflict", ex.getMessage(), req);
}
```

```java
// MeetingService.admitParticipant — use the domain exception, not IllegalStateException
if (participant.getWaitingRoomStatus() != WaitingRoomStatus.PENDING) {
    throw new BadRequestException("Participant is not in PENDING state");
}
```

(Optional but recommended: extract the repeated `ErrorResponse` builder into a private
`build(status, error, message, req)` helper in the handler — see 3.x style.)

---

### 1.2 Waiting participants stranded when host clicks "Start Now"

**Status: DONE** (realized differently than first sketched). `startScheduledMeeting`
was reworked into `startMeeting`, which returns the host token and **no longer sets
`ACTIVE`** — it only normalizes `SCHEDULED → READY`. The lone `READY → ACTIVE`
transition + `MEETING_STARTED` broadcast now live in the guarded `activateMeeting`
helper, called from `saveLivekitRoomSid` (the `room_started` webhook, i.e. on host
connect). So the two-writers race that stranded waiters is gone.

**Where:** `startScheduledMeeting` (`:196`) vs `saveLivekitRoomSid` (`:537-555`);
confirmed against `Meetings.tsx:42` (`handleStartMeeting`).

**Problem:** The `READY → ACTIVE` transition happens in two places but only
`saveLivekitRoomSid` broadcasts `MEETING_STARTED` (which releases `WAITING_FOR_HOST`
clients). Reproducible flow:

1. LATER meeting is `READY`; a participant knocks → `WAITING_FOR_HOST` (`:342`) and
   subscribes for `MEETING_STARTED`.
2. Host clicks "Start Now" → `/start` → `startScheduledMeeting` sets `ACTIVE` **without
   broadcasting**.
3. Host connects → `room_started` → `saveLivekitRoomSid` sees status already `ACTIVE`
   → `justWentActive == false` → **no broadcast**.
4. The waiting participant is never released.

**Fix:** Make the transition + release a single idempotent helper, and call it from
both paths.

```java
/** Transition a meeting to ACTIVE and release WAITING_FOR_HOST clients exactly once. */
private void activateMeeting(Meeting meeting) {
    if (meeting.getStatus() == MeetingStatus.ACTIVE) return;          // already live
    if (meeting.getStatus() == MeetingStatus.ENDED
            || meeting.getStatus() == MeetingStatus.CANCELED) return; // never resurrect (see 1.3)

    meeting.setStatus(MeetingStatus.ACTIVE);
    if (meeting.getActualStartTime() == null) {
        meeting.setActualStartTime(OffsetDateTime.now());
    }
    meetingRepository.save(meeting);
    broadcastMeetingStarted(meeting.getMeetingCode());
}
```

`startScheduledMeeting` keeps its `SCHEDULED`/`READY` guard, then calls
`activateMeeting(meeting)`. `saveLivekitRoomSid` sets the SID then calls
`activateMeeting(meeting)` instead of its inline status logic.

---

### 1.3 `saveLivekitRoomSid` can resurrect an ENDED/CANCELED meeting

**Status: DONE.** Folded into `activateMeeting`, which returns early for
`ENDED`/`CANCELED` so a late/duplicate `room_started` can no longer flip status back
to `ACTIVE` or emit a spurious `MEETING_STARTED`. The SID is still persisted.

**Where:** `saveLivekitRoomSid` (`:539-541`).

**Problem:** It unconditionally sets status to `ACTIVE`. A late or duplicate
`room_started` webhook arriving after the meeting ended would flip it back to `ACTIVE`
and emit a spurious `MEETING_STARTED` (`justWentActive` is true for `ENDED != ACTIVE`).

**Fix:** Folded into 1.2 — `activateMeeting` refuses to transition out of
`ENDED`/`CANCELED`. Keep persisting the SID regardless (useful for log correlation),
but only flip status via the guarded helper.

---

### 1.4 `admitParticipant` issues a token for a dead meeting

**Status: DONE.** `admitParticipant` now calls `validateMeetingActive(meeting)` after
`requireHost`, so admitting into an `ENDED`/`CANCELED` meeting is rejected (400)
before any token is minted.

**Where:** `admitParticipant` (`:564-587`).

**Problem:** No meeting-state check before `buildJoinedResponse`, which always mints a
6-hour LiveKit token. A host can admit someone into an `ENDED`/`CANCELED` meeting and
hand out a valid token.

**Fix:** Guard before admitting.

```java
Meeting meeting = getMeetingByCode(meetingCode);
requireHost(meeting);
validateMeetingActive(meeting);   // add this
```

---

### 1.5 Misleading exception semantics (401 vs 403/409)

**Status: DONE.** `requireHost` now throws `AccessDeniedException` (→403) and
`validateMeetingActive` throws `BadRequestException` (→400). The now-unused
`UnauthorizedException` import was dropped from `MeetingService`.

**Where:** `validateMeetingActive` (`:788`), `requireHost` (`:795`).

**Problem:** `validateMeetingActive` throws `UnauthorizedException` (→401) for "not
currently joinable" — a state/conflict condition, not an auth failure.
`requireHost` throws `UnauthorizedException` (→401) for an authenticated-but-not-the-host
user — that's a 403 Forbidden.

**Fix:**
- `validateMeetingActive` → `throw new BadRequestException("Meeting is not currently joinable");`
- `requireHost` → `throw new AccessDeniedException("Only the host can perform this action");`
  (`AccessDeniedException` already maps to 403 in `GlobalExceptionHandler`.)

---

## Phase 2 — Efficiency & robustness

### 2.1 LiveKit network call on every join

**Where:** `requiresAdmission` (`:823`) → `liveKitService.getRoomMetadata` →
`listRooms` REST call.

**Problem:** Every non-host knock **and** every `participant_joined` webhook makes a
synchronous round-trip to LiveKit just to read `accessType`. This adds latency to the
join hot path and couples joins to LiveKit availability (slow/down LiveKit blocks joins).

**Fix:** Persist `accessType` on the `Meeting` entity and read it from the row already
in hand.

```java
// Meeting.java
@Column(name = "access_type", length = 20)
@Builder.Default
private String accessType = "admit_first";
```

- `updateRoomMetadata(code, metadata)` parses out `accessType` and persists it to the
  meeting (single source of truth), in addition to pushing to LiveKit.
- `requiresAdmission(meeting)` becomes `!"open".equalsIgnoreCase(meeting.getAccessType())`
  with no network call. `extractAccessType`/`objectMapper` usage in this path goes away.

---

### 2.2 Double DB fetch per knock

**Where:** `knock` (`:309-310`) loads user + meeting, then `joinMeeting(code, userId)`
(`:438-440`) re-fetches both.

**Problem:** Redundant `getMeetingByCode` + `getUserById` queries on every knock.

**Fix:** Add a private overload that takes resolved entities; keep the public
`joinMeeting(code, userId)` (used by the webhook) as a thin resolver.

```java
public MeetingParticipant joinMeeting(String meetingCode, Long userId) {
    return joinMeeting(getMeetingByCode(meetingCode), getUserById(userId));
}

MeetingParticipant joinMeeting(Meeting meeting, User user) { ... }   // knock calls this
```

---

### 2.3 N+1 + O(n·m) in `getUserMeetings`

**Where:** `getUserMeetings` (`:752-771`).

**Problem:** One `count*` query per meeting in the stream (N+1); the hosted/participated
dedup is O(n·m).

**Fix:**
- Dedup via a `Set<Long>` of hosted ids instead of `noneMatch` over a list.
- Replace per-row counts with a single grouped query, e.g.
  `@Query("SELECT mp.meeting.id, COUNT(...) ... GROUP BY mp.meeting.id")` returning a map
  keyed by meeting id, then look up in-memory.

---

### 2.4 No uniqueness guard on active participant rows

**Where:** `joinMeeting` check-then-insert (`:446-470`).

**Problem:** Concurrent knocks (double-click) can both see no active row and insert
duplicates — there's no constraint or lock.

**Fix:** Add a partial unique index and handle the violation as an idempotent re-join.

```sql
CREATE UNIQUE INDEX uq_active_participant
ON meeting_participants (meeting_id, user_id)
WHERE left_at IS NULL;
```

---

### 2.5 `generateMeetingCode` has no collision retry

**Where:** `generateMeetingCode` (`:922`), `meeting_code` unique constraint.

**Problem:** On the (astronomically rare) collision, `save` throws
`DataIntegrityViolationException` → currently a 500.

**Fix:** Generate-and-check in a small bounded loop (retry a handful of times before
failing), or catch the violation and regenerate.

---

### 2.6 Instant-meeting host loses language metadata

**Where:** `createInstantMeeting` (`:86`, `buildHostMetadata` `:811-815`).

**Problem:** The instant host token carries `"{}"`, whereas `buildJoinedResponse`
embeds the user's sign/caption language codes. The instant host's UI can't bootstrap
language prefs, and `InstantMeetingCreatedResponse` omits the fields.

**Fix:** Build the host token with
`liveKitService.buildParticipantMetadata(signLanguageCode, captionLanguageCode)` (same
helper `buildJoinedResponse` uses) and add the two language fields to
`InstantMeetingCreatedResponse`. Delete `buildHostMetadata`. *(Confirm this is desired —
if the instant host is intentionally language-agnostic, document it instead.)*

---

### 2.7 Dead code: `leaveMeeting`

**Where:** `leaveMeeting(String, Long)` (`:487`).

**Problem:** Not wired to any REST/STOMP endpoint. Leaving is handled client-side
(LiveKit disconnect → `participant_left` → `handleDisconnect`). The `leaveMeeting`
references found elsewhere are the frontend function and docs, not this method.

**Fix:** Delete it, or expose a graceful-leave endpoint if one is actually intended.

---

## Phase 3 — DRY / duplication

### 3.1 `endMeeting` vs `endMeetingFromWebhook` (~90% duplicate)

**Where:** `:234-254` and `:261-286`.

**Fix:** Extract the participant-closing loop.

```java
private void closeActiveParticipants(Meeting meeting) {
    List<MeetingParticipant> active = participantRepository.findActiveParticipantsByMeeting(meeting);
    OffsetDateTime now = OffsetDateTime.now();
    active.forEach(p -> {
        p.setLeftAt(now);
        if (p.getWaitingRoomStatus() == WaitingRoomStatus.PENDING) {
            broadcastToUser(p.getUser().getEmail(), MeetingEventType.MEETING_ENDED,
                    p.getUser().getId(), p.getUser().getName());
        }
    });
    participantRepository.saveAll(active);
}
```

Both methods keep their own status guard, set `ENDED` + `actualEndTime`, then call
`closeActiveParticipants(meeting)`.

---

### 3.2 STOMP topic/queue strings duplicated

**Where:** `:384`, `:552`, `:854` (`/topic/meeting/{code}/events`), `:871`
(`/queue/meeting-events`).

**Fix:** Centralize destination naming (and ideally the whole publish) — see 4.x
`MeetingEventPublisher`. Minimum: `private static String eventsTopic(String code)`.

---

### 3.3 Three near-duplicate create methods

**Where:** `createLaterMeeting` (`:110`), `createScheduledMeeting` (`:146`); title
defaulting duplicated at `:114-116` / `:150-152`.

**Fix:** Extract `resolveTitle(request.getTitle(), host)` and a shared base
`Meeting.builder()` seed; each method sets only the type/status/time deltas.

---

### 3.4 Host-action preamble duplicated

**Where:** `admitParticipant`/`denyParticipant` (`:565-571`, `:593-599`); partially
`kick`/`mute`.

**Fix:**

```java
private record HostContext(Meeting meeting, User target, MeetingParticipant participant) {}

private HostContext requireHostThenFindWaiter(String code, Long targetUserId) {
    Meeting meeting = getMeetingByCode(code);
    requireHost(meeting);
    User target = getUserById(targetUserId);
    MeetingParticipant p = participantRepository.findActiveParticipant(meeting, target)
            .orElseThrow(() -> new ResourceNotFoundException("Participant not in waiting room"));
    return new HostContext(meeting, target, p);
}
```

---

### 3.5 `ObjectMapper` re-instantiated

**Where:** `MeetingService` (`:47`), `LiveKitService` (`:38`).

**Fix:** Inject the Spring-managed bean instead of `new ObjectMapper()`. (In
`MeetingService` this disappears entirely once 2.1 removes JSON parsing from the join
path.)

---

## Phase 4 — SOLID / structural split

### 4.1 Split the God class

**Where:** the whole 930-line `MeetingService`.

**Problem:** It owns creation, lifecycle, join handshake, host moderation, chat,
queries, code generation, JSON parsing, and STOMP broadcasting — far more than one
reason to change.

**Fix:** Decompose along responsibility lines, sharing small helpers:

- `MeetingLifecycleService` — create (×3) / start / cancel / end / webhook-end
- `MeetingJoinService` (a.k.a. WaitingRoom) — knock / cancelKnock / joinMeeting /
  admit / deny / sticky-admit / deny-cooldown
- `HostModerationService` — kick / mute / spotlight / updateRoomMetadata
- `MeetingQueryService` — getMeetingDetail / getActiveParticipants / getUserMeetings /
  chat history
- `MeetingEventPublisher` — owns `SimpMessagingTemplate`, all topic/queue names, and
  the `broadcastToUser` / `notifyHost...` / `broadcastMeetingStarted` methods (absorbs
  3.2)

Shared lookups (`getMeetingByCode`, `getCurrentUser`, `getUserById`, `requireHost`)
move to a small `MeetingAccess` helper injected where needed.

### 4.2 Consistent LiveKit-teardown ownership

**Where:** `cancelMeeting` destroys the room inside the service (`:219-225`), but
`endMeeting` relies on the controller to call `liveKitService.endRoom`
(`MeetingController.java:83-84`).

**Fix:** Put room teardown in the service (`endMeeting` calls `liveKitService.endRoom`
itself) so the controller can't forget and the two "tear down a meeting" paths behave
identically.

---

## Cleanliness nits (fold into whichever phase touches the line)

- `:500` — `java.time.Duration.between(...)` is fully qualified though `Duration` is
  already imported (`:26`).
- `buildHostMetadata()` (`:811`) returns a constant — make it `static final` (or delete
  per 2.6).
- `knock` ENDED branch (`:314`) reports `isHost(false)` even when the caller is the host.
- Capture `OffsetDateTime.now()` once per method (e.g. `endMeeting` `:239`/`:243`).

## Related (outside `MeetingService`, but it affects this code)

`MeetingParticipant.equals` (`MeetingParticipant.java:84-92`) compares only
`(meeting, user)`, yet the table holds multiple rows per pair across re-joins. Distinct
session rows are therefore `.equals()` → true, and `Meeting.participants` (a `HashSet`)
silently dedups them. `MeetingService` avoids this by always querying the repository,
but anyone using the entity collection will hit it. Consider keying `equals` on `id`.

---

## Suggested execution order

1. **1.1, 1.4, 1.5** — exception/status fixes (tiny, high value).
2. **1.2 + 1.3** — `activateMeeting` helper (one change fixes both).
3. **3.1, 3.3, 3.4** — dedup so the surface area shrinks before the split.
4. **2.1, 2.2** — kill the LiveKit call + double fetch on the join path.
5. **2.3–2.7** — remaining robustness items.
6. **4.1, 4.2** — structural split, last, on the now-smaller code.
