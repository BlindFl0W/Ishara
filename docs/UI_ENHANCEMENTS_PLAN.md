# UI & Logic Enhancements — Final Plan v3

---

## Changes from v2

| # | Change |
|---|--------|
| 1 | **Three decoupled endpoints** — separate `POST /meetings/instant`, `POST /meetings/later`, `POST /meetings/scheduled`, each with own request DTO, response DTO, and service method |
| 2 | **New `LATER` meeting type** — added to `MeetingType` enum alongside `INSTANT` and `SCHEDULED` |
| 3 | **Remove `participantName`** — dropped from `MeetingParticipant` entity and DB column entirely |
| 4 | **Hosted meetings** — category shows only ended + active meetings where user is host |
| 5 | **Host-join-first** — backend enforced in LiveKit token endpoint |
| 6 | No more open questions — all resolved |

---

## Proposed Changes

### Workstream 1 — Backend Changes

---

#### [MODIFY] `MeetingStatus.java`

```java
public enum MeetingStatus {
    READY,       // was CREATED — meeting created, can start anytime
    SCHEDULED,   // has a future start time
    ACTIVE,      // currently live
    ENDED,
    CANCELED
}
```
Update all references (`validateMeetingActive`, `saveLivekitRoomSid`, `startScheduledMeeting`, `getUserMeetings`, etc.) from `CREATED` → `READY`.

---

#### [MODIFY] `MeetingType.java`

```java
public enum MeetingType {
    INSTANT,    // starts immediately, host skips greenroom
    LATER,      // NEW — created for later, starts when host clicks "Start Now"
    SCHEDULED   // has scheduled start/end times
}
```

---

#### [DELETE] `MeetingSettings.java`

Remove the `@Embeddable` class. Remove `@Embedded private MeetingSettings settings` from `Meeting.java`. The 5 columns (`waiting_room_enabled`, `mute_on_join`, `chat_enabled`, `screen_share_enabled`, `max_participants`) will be dropped.

All moderation moves to LiveKit room metadata (ephemeral, set by host in-meeting).

---

#### [MODIFY] `MeetingParticipant.java`

Remove `participantName` field and its `@Column`. The participant's display name is always `user.getName()`.

#### [MODIFY] `MeetingParticipantResponse.java`

Remove `participantName` field.

#### [MODIFY] `MeetingMapper.java`

Remove `participantName` mapping.

---

#### [MODIFY] `UserSummaryResponse.java`

Add `avatarUrl`:
```java
private String avatarUrl;  // presigned MinIO URL, nullable
```
Update `UserMapper` to generate presigned avatar URL from `user.getImagePath()`.

---

#### Three Decoupled Creation Endpoints

##### [MODIFY] `CreateInstantMeetingRequest.java`

```java
@Data @NoArgsConstructor @AllArgsConstructor
public class CreateInstantMeetingRequest {
    private String title;        // optional, defaults to "{username}'s Meeting"
    private String description;  // optional
}
```
Remove `settings` field.

##### [NEW] `CreateLaterMeetingRequest.java`

```java
@Data @NoArgsConstructor @AllArgsConstructor
public class CreateLaterMeetingRequest {
    private String title;        // optional
    private String description;  // optional
}
```

##### [MODIFY] `CreateScheduledMeetingRequest.java`

```java
@Data @NoArgsConstructor @AllArgsConstructor
public class CreateScheduledMeetingRequest {
    private String title; // optional
    private String description;
    @NotNull private OffsetDateTime scheduledStartTime;
    private OffsetDateTime scheduledEndTime; // optional
}
```
Remove `settings` field.

##### [NEW] `InstantMeetingCreatedResponse.java`

```java
@Data @Builder @NoArgsConstructor @AllArgsConstructor
public class InstantMeetingCreatedResponse {
    private Long meetingId;
    private String meetingCode;
    private String title;
    private String hostName;
    private MeetingType type; // INSTANT
    private String joinUrl;
    private String livekitToken;
    private String livekitUrl;
}
```

##### [MODIFY] `MeetingCreatedResponse.java`

Remove `settings` field. This DTO is used for LATER and SCHEDULED meetings.
```java
@Data @Builder @NoArgsConstructor @AllArgsConstructor
public class MeetingCreatedResponse {
    private Long meetingId;
    private String meetingCode;
    private String title;
    private String hostName;
    private MeetingType type; // LATER or SCHEDULED
    private OffsetDateTime scheduledStartTime; // nullable
    private String joinUrl;
}
```

---

#### [MODIFY] `MeetingController.java`

Three creation endpoints:
```java
@PostMapping("/instant")    // CreateInstantMeetingRequest → InstantMeetingCreatedResponse (with token)
@PostMapping("/later")      // CreateLaterMeetingRequest  → MeetingCreatedResponse (no token)
@PostMapping("/scheduled")  // CreateScheduledMeetingRequest → MeetingCreatedResponse (no token)
@PostMapping("/{code}/cancel")  // NEW — cancel READY or SCHEDULED meetings
```

---

#### [MODIFY] `MeetingService.java`

Three service methods:

**`createInstantMeeting(CreateInstantMeetingRequest)`**:
- Create meeting: `type=INSTANT`, `status=READY`, `actualStartTime=now()`.
- Generate LiveKit token for host immediately.
- Return response with `livekitToken` + `livekitUrl`.

**`createLaterMeeting(CreateLaterMeetingRequest)`** [NEW]:
- Create meeting: `type=LATER`, `status=READY`.
- No LiveKit token. Return meeting code + join URL.

**`createScheduledMeeting(CreateScheduledMeetingRequest)`**:
- Create meeting: `type=SCHEDULED`, `status=SCHEDULED`, set `startTime`/`endTime`.
- No LiveKit token.

**`cancelMeeting(String meetingCode)`** [NEW]:
- Verify host ownership.
- Only `READY` or `SCHEDULED` can be canceled.
- Set status `CANCELED`. Destroy LiveKit room if exists.

**Other changes**:
- `validateMeetingActive()`: accept `READY` or `ACTIVE` status.
- `startScheduledMeeting()`: also accept `READY` status (for "Start Now" on later meetings).
- `joinMeeting()`: remove `participantName` parameter, use `user.getName()`.
- `joinMeeting()`: remove max-participants check (unlimited).
- Remove `buildSettings()` helper.

---

#### [MODIFY] `LiveKitTokenController` / token endpoint

- Remove `participantName` query parameter.
- **Host-join-first enforcement**: Before issuing a token to a non-host participant, check room metadata for `hostJoinFirst`. If `true`, query `participantRepository` to see if the host has an active session. If not, return `status: WAITING` with a message like "Waiting for host to start the meeting."

---

### Workstream 2 — Dashboard Meeting Cards

---

#### [MODIFY] [Meetings.tsx](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/pages/dashboard/components/meetings/Meetings.tsx)

Five sections with classification:

```typescript
const live      = meetings.filter(m => m.status === 'ACTIVE' && m.host.id !== currentUserId);
const ready     = meetings.filter(m => m.status === 'READY');
const scheduled = meetings.filter(m => m.status === 'SCHEDULED');
const hosted    = meetings.filter(m => m.host.id === currentUserId 
                    && (m.status === 'ACTIVE' || m.status === 'ENDED'));
const latest    = meetings.filter(m => m.status === 'ENDED' && m.host.id !== currentUserId);
```

Each section: icon, title, count badge, collapsible, empty state.
Pass category-specific props to `MeetingCard`.

Handlers:
- `cancelMeeting(code)` → `meetingService.cancelMeeting(code)` + refresh
- `startMeeting(code)` → `meetingService.startMeeting(code)` + navigate to `/join/:code`
- `joinMeeting(code)` → navigate to `/join/:code`

---

#### [MODIFY] [MeetingCard.tsx](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/pages/dashboard/components/meeting-card/MeetingCard.tsx)

| Category | Buttons | Notes |
|----------|---------|-------|
| Live | "Join Now" (green, pulse dot) | — |
| Ready | "Start Now" + "Cancel" | Cancel shows confirmation dialog |
| Scheduled | "Start Now" + "Cancel" | Start before scheduled time shows inline confirmation |
| Hosted | Expand-only | Shows ended + active meetings where user is host |
| Latest | Expand-only | Shows ended meetings where user participated |

Cancel confirmation: *"Cancel this meeting? This can't be undone."* with "Yes, cancel" (danger) + "Keep it".

---

#### [MODIFY] CSS files

`meeting-card.module.css`: Add `.card--live`, `.btn-start`, `.btn-cancel`, `.btn-join-now`, `.live-pulse`, `.confirm-inline`, `.cancel-modal`.

`meetings.module.css`: Add section group/header styles with icons and count badges.

---

### Workstream 3 — Replace Modal with Dropdown

---

#### [MODIFY] [Header.tsx](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/pages/dashboard/components/header/Header.tsx)

- Remove `CreateMeetingModal` import and render.
- Add dropdown state + click-outside.
- Render `<NewMeetingDropdown>`.

---

#### [NEW] `NewMeetingDropdown.tsx` + `MeetingLinkCard.tsx` + CSS

In `dashboard/components/header/`:

Three dropdown items:

1. **Create a meeting for later** — `fa-solid fa-link`
   - Shows inline mini-form: optional title + description inputs.
   - Calls `meetingService.createLaterMeeting({ title, description })`.
   - Shows `<MeetingLinkCard>` with the join link + copy button.

2. **Start an instant meeting** — `fa-solid fa-video`
   - Calls `meetingService.createInstantMeeting({ })`.
   - Response includes `livekitToken` + `livekitUrl`.
   - Navigate to `/meeting/:code` with `{ micOn: false, camOn: false, livekitToken, livekitUrl, isHost: true }`, skipping greenroom.

3. **Schedule in Google Calendar** — `fa-brands fa-google`
   - Disabled, "Coming soon" badge.

---

#### [DELETE] `CreateMeetingModal.tsx` + `CreateMeetingModal.module.css`

---

### Workstream 4 — Meeting Room: Top Bar, Host Controls, Control Bar

---

#### [NEW] [MeetingTopBar.tsx](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/pages/MeetingRoom/components/MeetingTopBar/MeetingTopBar.tsx) + CSS

```
[ Clock | Code + Copy ]        [ Meeting Title ]        [ 👥 3 Participants ]
        left                       center                      right
```

- Left: timer + code with copy button.
- Center: `meetingDetail.title`.
- Right: participant icon + count number (to the right of icon) → opens participants sidebar.
- Semi-transparent, compact (48px).

---

#### [NEW] [HostControlsSidebar.tsx](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/pages/MeetingRoom/components/HostControlsSidebar/HostControlsSidebar.tsx) + CSS

Slide-in sidebar, host-only. Three sections:

**Meeting Moderation** (toggles, all ON by default):
- Allow screen sharing → `screenShareEnabled`
- Allow reactions → `reactionsEnabled`
- Allow microphone → `micEnabled`
- Allow camera → `cameraEnabled`

**Chat Moderation** (toggle, ON by default):
- Allow messages → `chatEnabled`

**Meeting Access** (defaults: `hostJoinFirst: false`, `accessType: 'admit_first'`):
- Host must join first → toggle → `hostJoinFirst`
- Access type → radio: "Open" / "Admit first" → `accessType`

Each toggle calls `meetingService.updateRoomMetadata()`.

---

#### [MODIFY] [MeetingControlBar.tsx](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/pages/MeetingRoom/components/MeetingControlBar/MeetingControlBar.tsx) + CSS

New layout:
```
[ Mic Cam Screen Hand React | Sep | CC Settings | Sep | More End ]    [ Chat  HostControls ]
                        center                                              right
```

- Remove `meeting-info` (moved to top bar).
- `controls-right`: Chat + Host Controls (host-only) instead of Participants.
- Responsive: ≤900px moves right-group items into "more" menu.

---

#### [MODIFY] [MeetingRoom.tsx](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/pages/MeetingRoom/MeetingRoom.tsx)

- Render `<MeetingTopBar>` above `main-content`.
- Add `isHostControlsOpen` state.
- Render `<HostControlsSidebar>` (host-only).
- Sync new room metadata fields via `RoomMetadataChanged`.
- Enforce toggles for non-host (disable mic/cam/reactions/screen if metadata says OFF).
- **Page refresh → greenroom**: If no `routeState.livekitToken`, redirect to `/join/:code`.
- Remove all `displayName`/`routeDisplayName` logic — use `backendDisplayName` only.
- Remove `MeetingRouteState.userName`.

---

#### [MODIFY] [MeetingSidebar.tsx](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/pages/MeetingRoom/components/MeetingSidebar/MeetingSidebar.tsx)

- Show avatar `<img>` from `user.avatarUrl` for each participant; fallback to initial-letter circle.
- Remove `participantName` references — use `user.name` or `lkp.name`.
- Chat toggle stays as-is.

---

#### [MODIFY] [JoinMeeting.tsx](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/pages/JoinMeeting/JoinMeeting.tsx)

- Remove display name input, `setDisplayName` state.
- Use `user.name` from `authService.getCurrentUser()`.
- Remove `participantName` from `livekitService.getToken()`.

#### [MODIFY] `JoinSettings.tsx`
- Remove name input field and related props.

---

#### [MODIFY] [livekitMetadata.ts](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/utils/livekitMetadata.ts)

```typescript
export interface RoomMetadata {
  spotlight?: string;
  forcedMuted?: string[];
  chatEnabled?: boolean;
  screenShareEnabled?: boolean;
  reactionsEnabled?: boolean;
  micEnabled?: boolean;
  cameraEnabled?: boolean;
  hostJoinFirst?: boolean;
  accessType?: 'open' | 'admit_first';
}
```

---

### Workstream 5 — Frontend Types & Services

---

#### [MODIFY] [meeting.types.ts](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/types/meeting.types.ts)

```typescript
export type MeetingStatus = "READY" | "SCHEDULED" | "ACTIVE" | "ENDED" | "CANCELED";
export type MeetingType = "INSTANT" | "LATER" | "SCHEDULED";

// Remove MeetingSettings interface entirely

export interface CreateInstantMeetingRequest {
  title?: string;
  description?: string;
}

export interface CreateLaterMeetingRequest {   // NEW
  title?: string;
  description?: string;
}

export interface CreateScheduledMeetingRequest {
  title?: string; // optional
  description?: string;
  scheduledStartTime: string;
  scheduledEndTime?: string; // optional
}

export interface InstantMeetingCreatedResponse {
  meetingId: number;
  meetingCode: string;
  title: string;
  hostName: string;
  type: MeetingType; // INSTANT
  joinUrl: string;
  livekitToken: string;
  livekitUrl: string;
}

export interface MeetingCreatedResponse {
  meetingId: number;
  meetingCode: string;
  title: string;
  hostName: string;
  type: MeetingType; // LATER or SCHEDULED
  scheduledStartTime: string | null;
  joinUrl: string;
}

export interface UserSummaryResponse {
  id: number;
  username: string;
  email: string;
  avatarUrl?: string;  // NEW
}

// Remove participantName from MeetingParticipantResponse
// Remove settings from MeetingDetailResponse, MeetingResponse
```

---

#### [MODIFY] [meeting.service.ts](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/services/meeting.service.ts)

```typescript
createInstantMeeting: async (req: CreateInstantMeetingRequest) => { // returns InstantMeetingCreatedResponse
  const res = await apiClient.post<InstantMeetingCreatedResponse>('/meetings/instant', req);
  return res.data;
},
createLaterMeeting: async (req: CreateLaterMeetingRequest) => {             // NEW
  const res = await apiClient.post<MeetingCreatedResponse>('/meetings/later', req);
  return res.data;
},
createScheduledMeeting: async (req: CreateScheduledMeetingRequest) => { ... }, // existing, updated
cancelMeeting: async (code: string) => {                                      // NEW
  await apiClient.post<void>(`/meetings/${code}/cancel`);
},
```

#### [MODIFY] [livekit.service.ts](file:///c:/Users/Predator/Data/UNI/GP/Ishara/frontend/ishara-front/src/services/livekit.service.ts)

Remove `participantName` parameter from `getToken()`.

---

## Component Tree Summary

```
MeetingRoom
├── MeetingTopBar [NEW] — clock, code, title (center), participants (right)
├── main-content
│   ├── MeetingStage
│   ├── MeetingSidebar (with avatars, no participantName)
│   └── HostControlsSidebar [NEW, host-only]
└── MeetingControlBar — centered controls, Chat+HostControls on right

Dashboard
├── Header → NewMeetingDropdown [NEW] + MeetingLinkCard [NEW]
└── Meetings (5 sections: Live, Ready, Scheduled, Hosted, Latest)
```

---

## Verification Plan

```bash
cd backend/ishara-back && mvn compile        # backend compiles
cd frontend/ishara-front && npm run build    # frontend type-checks
```

Browser tests: all 5 card categories, cancel flow, dropdown (3 options), create-for-later form, instant → skip greenroom, host controls toggles, top bar layout, page refresh → greenroom, participant avatars, responsive at 1920/1024/768/375px.
