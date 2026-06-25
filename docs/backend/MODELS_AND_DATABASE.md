# Models & Database

---

## Entity Relationship Diagram

### Relationship Matrix

| Source Entity | Cardinality | Target Entity | Foreign Key / Mapping | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **`User`** | `1 : N` | `Meeting` | `host_id` | Host who created the meeting. |
| **`User`** | `1 : N` | `MeetingParticipant` | `user_id` | Room join history. |
| **`User`** | `1 : N` | `SignLanguageRequest` | `requester_id` | Initiator of translation request. |
| **`User`** | `1 : N` | `VideoTranslation` | `uploader_id` | Owner of uploaded video. |
| **`User`** | `1 : N` | `MeetingChat` | `sender_id` | Author of chat message. |
| **`Meeting`** | `1 : N` | `MeetingParticipant` | `meeting_id` | Members in the meeting session. |
| **`Meeting`** | `1 : N` | `Recording` | `meeting_id` | Archived video of the session. |
| **`Meeting`** | `1 : N` | `Summary` | `meeting_id` | Generated text/file summaries. |
| **`Meeting`** | `1 : N` | `Caption` | `meeting_id` | Generated session transcriptions. |
| **`Meeting`** | `1 : 1` | `MeetingSettings` | *Embedded* | Toggle configurations for the room. |
| **`Language`** | `1 : N` | `User` | `preferred_sign/caption_language` | Preferences of the user. |
| **`Language`** | `1 : N` | `VideoTranslation` | `source_sign/target_spoken_language` | Languages of translated video. |

---

## Database Schema Tables

### 1. `users`
Tracks registered accounts, authorization details, and preferences.

| Column | Data Type | Constraints / Keys | Description / Default |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `PK`, `IDENTITY` | Auto-incrementing identifier. |
| `username` | `VARCHAR(100)` | `NOT NULL` | Display username. |
| `email` | `VARCHAR(255)` | `UNIQUE`, `NOT NULL` | Auth principal email identifier. |
| `password_hash` | `VARCHAR(255)` | `NOT NULL` | BCrypt password hash. |
| `preferred_sign_language_code` | `VARCHAR(10)` | `FK` references `languages(code)` | Default chosen sign language. |
| `preferred_caption_language_code`| `VARCHAR(10)` | `FK` references `languages(code)` | Default spoken text language. |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | Auto-set on creation (non-updatable). |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | Auto-updated on every change. |

### 2. `meetings`
Tracks active, scheduled, or previously ended collaboration rooms.

| Column | Data Type | Constraints / Keys | Description / Default |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `PK`, `IDENTITY` | Primary key. |
| `meeting_code` | `VARCHAR(50)` | `UNIQUE`, `NOT NULL` | Public room code (e.g. `ABC-DEF-GHI`). |
| `host_id` | `BIGINT` | `FK` references `users(id)` | Relates to the meeting owner. |
| `title` | `VARCHAR(255)` | `NOT NULL` | Name of the meeting room. |
| `description` | `TEXT` | — | Optional detailed description. |
| `type` | `VARCHAR(50)` | `NOT NULL` | Enum: `INSTANT`, `SCHEDULED`, `RECURRING`. |
| `status` | `VARCHAR(50)` | `NOT NULL` | Enum: `SCHEDULED`, `ACTIVE`, `ENDED`, `CANCELED`. |
| `start_time` | `TIMESTAMPTZ` | — | Planned start time. |
| `end_time` | `TIMESTAMPTZ` | — | Planned end time. |
| `actual_start_time` | `TIMESTAMPTZ` | — | Real start timestamp. |
| `actual_end_time` | `TIMESTAMPTZ` | — | Real end timestamp. |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | Time of creation. |
| `livekit_room_sid` | `VARCHAR(100)`| — | The LiveKit room SID assigned by the SFU. |
| **Embedded Settings** | | | |
| `waiting_room_enabled` | `BOOLEAN` | `NOT NULL` | Default: `FALSE`. |
| `mute_on_join` | `BOOLEAN` | `NOT NULL` | Default: `FALSE`. |
| `chat_enabled` | `BOOLEAN` | `NOT NULL` | Default: `TRUE`. |
| `screen_share_enabled` | `BOOLEAN` | `NOT NULL` | Default: `TRUE`. |
| `max_participants` | `INTEGER` | `NOT NULL` | Default: `10`. |

### 3. `meeting_participants`
Stores room attendance records, mic/cam states, and STOMP session keys.

| Column | Data Type | Constraints / Keys | Description / Default |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `PK`, `IDENTITY` | Primary key. |
| `meeting_id` | `BIGINT` | `FK` references `meetings(id)` | Associated meeting session. |
| `user_id` | `BIGINT` | `FK` references `users(id)` | User joining the session. |
| `participant_name` | `VARCHAR(255)` | `NOT NULL` | Denormalized username for fast reads. |
| `role` | `VARCHAR(50)` | `NOT NULL` | Enum: `HOST`, `PARTICIPANT`, `INTERPRETER`. |
| `joined_at` | `TIMESTAMPTZ` | `NOT NULL` | Timestamp user joined. |
| `left_at` | `TIMESTAMPTZ` | — | Timestamp user left (null if active). |
| `livekit_participant_sid`| `VARCHAR(100)`| — | LiveKit Participant SID (for webhooks). |
| `livekit_identity` | `VARCHAR(100)`| — | LiveKit participant identity string. |
| `disconnect_reason` | `VARCHAR(50)` | — | Why the participant disconnected. |
| `waiting_room_status` | `VARCHAR(20)` | `NOT NULL` | Enum: `ADMITTED`, `PENDING`, `DENIED`. |

### 4. `video_translations`
Stores sign-language video files uploaded by users and their text predictions.

| Column | Data Type | Constraints / Keys | Description / Default |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `PK`, `IDENTITY` | Primary key. |
| `uploader_id` | `BIGINT` | `FK` references `users(id)` | Uploader of the video. |
| `source_sign_language_code` | `VARCHAR(10)` | `FK` references `languages(code)` | e.g. `ArSL` (Arabic Sign). |
| `target_spoken_language_code`| `VARCHAR(10)` | `FK` references `languages(code)` | e.g. `AR` (Arabic). |
| `video_title` | `VARCHAR(255)` | — | User-assigned video title. |
| `video_path` | `VARCHAR(512)` | `NOT NULL` | MinIO storage file path key. |
| `translated_text` | `TEXT` | — | Predicted target translation text. |
| `glosses` | `JSONB` | — | JSON array of glosses predicted by Conformer. |
| `status` | `VARCHAR(50)` | `NOT NULL` | Enum: `PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`. |
| `error_message` | `TEXT` | — | Captured error stack on pipeline failure. |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | Time of request creation. |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | Time of last update. |

### 5. `languages`
Stores available sign and spoken languages. Reads are heavily cached.

| Column | Data Type | Constraints / Keys | Description / Default |
| :--- | :--- | :--- | :--- |
| `code` | `VARCHAR(10)` | `PK` | e.g. `ASL`, `ArSL`, `EN`, `AR`. |
| `name` | `VARCHAR(100)` | `NOT NULL` | Readable name of language. |
| `type` | `VARCHAR(50)` | `NOT NULL` | Enum: `SPOKEN`, `SIGN`. |

### 6. `captions`
Contains session translations cached as JSON timelines.

| Column | Data Type | Constraints / Keys | Description / Default |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `PK`, `IDENTITY` | Primary Key. |
| `meeting_id` | `BIGINT` | `FK` references `meetings(id)` | Linked room. |
| `user_id` | `BIGINT` | `FK` references `users(id)` | Speaker of transcription. |
| `language_code` | `VARCHAR(10)` | `FK` references `languages(code)`| Language of transcription. |
| `caption_data` | `JSONB` | — | Array of segments: `[{text, start, end}]`. |
| `generated_at` | `TIMESTAMPTZ` | `NOT NULL` | Time of creation. |

### 7. `recordings`
Stores archived video recordings of ended meetings.

| Column | Data Type | Constraints / Keys | Description / Default |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `PK`, `IDENTITY` | Primary Key. |
| `meeting_id` | `BIGINT` | `FK` references `meetings(id)` | Associated session. |
| `video_path` | `VARCHAR(512)` | `NOT NULL` | MinIO storage file path key. |
| `chat_log` | `JSONB` | — | Archived chat history snapshot JSON. |
| `recorded_at` | `TIMESTAMPTZ` | `NOT NULL` | Time of recording completion. |

### 8. `summaries`
Stores AI-generated notes and summaries of finished meetings.

| Column | Data Type | Constraints / Keys | Description / Default |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `PK`, `IDENTITY` | Primary Key. |
| `meeting_id` | `BIGINT` | `FK` references `meetings(id)` | Associated session. |
| `summary_text` | `TEXT` | — | Raw summary text block. |
| `summary_file_path` | `VARCHAR(512)` | — | MinIO path key to PDF summary file. |
| `ai_model_used` | `VARCHAR(100)` | — | Model descriptor text. |
| `generated_at` | `TIMESTAMPTZ` | `NOT NULL` | Time of generation. |

### 9. `sign_language_requests`
Maintains records of real-time translation toggle requests inside a meeting room.

| Column | Data Type | Constraints / Keys | Description / Default |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `PK`, `IDENTITY` | Primary Key. |
| `meeting_id` | `BIGINT` | `FK` references `meetings(id)` | Linked room session. |
| `requester_id` | `BIGINT` | `FK` references `users(id)` | User requesting translation. |
| `sign_language_code` | `VARCHAR(10)` | `FK` references `languages(code)`| Input sign language code. |
| `target_language_code`| `VARCHAR(10)` | `FK` references `languages(code)`| Output spoken language code. |
| `requested_at` | `TIMESTAMPTZ` | `NOT NULL` | Time of request. |
| `approved` | `BOOLEAN` | — | Set by host to enable interpreter. |
| `approved_by_id` | `BIGINT` | `FK` references `users(id)` | Host user ID. |
| `approved_at` | `TIMESTAMPTZ` | — | Timestamp of approval. |

### 10. `meeting_chats`
Stores real-time text chat logs associated with meeting sessions.

| Column | Data Type | Constraints / Keys | Description / Default |
| :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `PK`, `IDENTITY` | Primary Key. |
| `meeting_id` | `BIGINT` | `FK` references `meetings(id)` | Linked room session. |
| `sender_id` | `BIGINT` | `FK` references `users(id)` | Sender user. |
| `sender_name` | `VARCHAR(255)` | `NOT NULL` | Denormalized display name. |
| `message` | `TEXT` | `NOT NULL` | Sent message body. |
| `sent_at` | `TIMESTAMPTZ` | `NOT NULL` | Timestamp. |

---

## Base Entity

`BaseEntity` is a `@MappedSuperclass` providing audit fields:

| Field | Type | Annotation | Notes |
|-------|------|-----------|-------|
| `createdAt` | `OffsetDateTime` | `@CreationTimestamp` | Auto-set on insert, non-updatable |
| `updatedAt` | `OffsetDateTime` | `@UpdateTimestamp` | Auto-set on every update |

**Entities extending BaseEntity**: `User`, `VideoTranslation`

**Entities NOT extending BaseEntity** (have their own timestamp fields): `Meeting`, `MeetingParticipant`, `Caption`, `Recording`, `Summary`, `SignLanguageRequest`, `MeetingChat`, `Language`

---

## Entity Details

### User
- **Table**: `users`
- **Indexes**: `email`, `username`
- **ID**: `IDENTITY` (auto-increment)
- **Relationships**: hosts meetings, joins as participant, uploads translations, requests sign language, preferred languages
- **Password**: stored as BCrypt hash in `password_hash` column
- **Key constraint**: `email` is UNIQUE

### Meeting
- **Table**: `meetings`
- **Indexes**: `host_id`, `start_time`
- **Key field**: `meetingCode` (UNIQUE, 50 chars) — used as the public identifier in URLs and STOMP topics
- **Embedded**: `MeetingSettings` via `@Embedded`
- **Cascade**: `ALL` + `orphanRemoval` on participants and chat messages
- **Status lifecycle**: `SCHEDULED` → `ACTIVE` → `ENDED` (or `CANCELED`)

### MeetingParticipant
- **Table**: `meeting_participants`
- **Indexes**: `meeting_id`, `user_id`
- **Tracks**: join/leave times, LiveKit identifiers, waiting room status, disconnect reason
- **Equality**: based on `meeting` + `user` combination

### VideoTranslation
- **Table**: `video_translations`
- **Indexes**: `user_id`
- **JSON column**: `glosses` stored as PostgreSQL `jsonb`
- **`videoPath`**: MinIO object key (e.g., `users/1/videos/uuid.mp4`)
- **Status lifecycle**: `PENDING` → `PROCESSING` → `COMPLETED` | `FAILED`

### Language
- **Table**: `languages`
- **ID**: `code` (String PK, 10 chars) — e.g., `ASL`, `EN`, `ArSL`
- **Cached**: `@Cacheable` with `READ_ONLY` strategy (data rarely changes)
- **Seeded**: via `data.sql` on every startup

### MeetingSettings (Embeddable)
- **Not a table** — embedded in `meetings` table as columns
- **Uses boxed types** (Boolean/Integer) so partial JSON updates work (null = "don't change")
- **Defaults**: waitingRoom=false, muteOnJoin=false, chat=true, screenShare=true, maxParticipants=10

### Caption
- **JSON column**: `captionData` as `jsonb` containing `List<CaptionSegment>`
- **`CaptionSegment`**: `{ text, startTime, endTime }` — timed caption segments

### Recording
- **JSON column**: `chatLog` as `jsonb` containing `List<ChatMessage>`
- **`videoPath`**: MinIO object key for recorded meeting video

### MeetingChat
- **Purpose**: Live chat messages during meetings (queryable, pageable)
- **Distinct from** `Recording.chatLog` (which is an archived snapshot)
- **`senderName`**: Denormalized for fast reads without joining users table

---

## Enums

| Enum | Values |
|------|--------|
| `LanguageType` | `SPOKEN`, `SIGN` |
| `MeetingStatus` | `SCHEDULED`, `ACTIVE`, `ENDED`, `CANCELED` |
| `MeetingType` | `INSTANT`, `SCHEDULED`, `RECURRING` |
| `MeetingEventType` | `PARTICIPANT_JOINED`, `PARTICIPANT_LEFT`, `MEETING_STARTED`, `MEETING_ENDED`, `MEDIA_STATE_CHANGED`, `HAND_RAISED`, `HAND_LOWERED`, `SCREEN_SHARE_STARTED`, `SCREEN_SHARE_STOPPED` |
| `ParticipantRole` | `HOST`, `PARTICIPANT`, `INTERPRETER` |
| `SignalType` | `OFFER`, `ANSWER`, `ICE_CANDIDATE` |
| `TranslationStatus` | `PENDING`, `PROCESSING`, `COMPLETED`, `FAILED` |
| `WaitingRoomStatus` | `ADMITTED`, `PENDING`, `DENIED` |

---

## Database Seed Data (`data.sql`)

Runs on every startup (`spring.sql.init.mode: always`). Uses `ON CONFLICT DO NOTHING` for idempotency.

**Sign Languages**:
| Code | Name |
|------|------|
| `ASL` | American Sign Language |
| `BSL` | British Sign Language |
| `ArSL` | Arabic Sign Language |

**Spoken Languages**:
| Code | Name |
|------|------|
| `EN` | English |
| `AR` | Arabic |
| `FR` | French |
| `ES` | Spanish |

---

## Schema Management

- **Strategy**: `ddl-auto: update` — Hibernate auto-creates/modifies tables
- **Caution**: Column renames are NOT supported (Hibernate creates new column, doesn't rename)
- **Production recommendation**: Migrate to Flyway or Liquibase for versioned migrations
