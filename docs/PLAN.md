# Live Captions Plan

> **Superseded (2026-06-14).** This speaker-side + translation draft is no longer the chosen
> design. See the approved design in [`LIVE_CAPTIONS.md`](./LIVE_CAPTIONS.md) (server-side
> LiveKit Agent, transcription-only v1, translation in Phase 2). Kept for historical context.

  ## Summary

  Build live speech captions as a backend-orchestrated, provider-agnostic streaming feature. Users see captions in their own
  spoken language regardless of the speaker’s language. Sign/spoken language preferences are optional, editable from home
  settings, and configurable inside a meeting. Spoken language is used as the STT language hint whenever available.

  ## Core Design

  - User preferences:
      - PUT /api/users/me/languages replaces both language preferences atomically.
      - Request: { "signLanguageCode": string | null, "spokenLanguageCode": string | null }.
      - null clears a preference; values must exist in languages with the correct type.
      - Frontend forms must always load both current values before saving to avoid accidental clears.

  - LiveKit metadata:
      - Include saved signLanguageCode and spokenLanguageCode in LiveKit token response/participant metadata for UI bootstrap.
      - Treat LiveKit metadata as UI state only, not as backend routing authority.

  - Caption routing:
      - Backend caption subscription state is authoritative.
      - Each active caption subscriber has a target spoken language.
      - Caption events are delivered through per-user queues, e.g. /user/queue/meeting/{code}/captions.

  - STT language hint:
      - Every speaker audio session sends the speaker’s current spoken language code when known.
      - Backend passes that spoken language to the STT provider as a transcription hint.
      - If no spoken language is known, backend requests provider auto-detection.
      - Hints improve latency/accuracy but do not override provider-detected language when the provider reports a confident
        different source language.

  ## Sequence Diagram

    ```mermaid
    sequenceDiagram
        actor Speaker
        actor Listener
        participant API as Backend API
        participant WS as Backend Audio WS
        participant STT as STT Provider
        participant DB as Database

        Note over Listener, API: 1. Setup and Subscription
        Listener->>API: PUT /api/users/me/languages (Save preferences)
        Listener->>API: Join Meeting and Enable Captions
        Listener->>API: STOMP Subscribe (/app/meeting/[code]/captions/subscribe)
        API->>API: Track Active Subscribers (0 to 1)
        API-->>Speaker: STOMP Broadcast (captionsNeeded true)

        Note over Speaker, WS: 2. Audio Capture and Streaming
        Speaker->>Speaker: Check mic enabled and captionsNeeded true
        Speaker->>WS: Connect WebSocket (/ws/captions/audio)
        Speaker->>WS: Send Session Metadata (JSON)
        loop Audio Capture
            Speaker->>WS: Send Audio Chunks (Binary)
            WS->>STT: Stream Audio and STT Hint
        end

        Note over STT, Listener: 3. Transcription, Translation and Delivery
        loop Transcription
            STT-->>API: Interim/Final Transcript (Source Language)
            API->>API: Compute active target languages
            alt Source Language differs from Target Language
                API->>STT: Translate text
                STT-->>API: Translated text
            end
            API-->>Listener: STOMP Delivery (/user/queue/meeting/[code]/captions)
        end

        Note over API, DB: 4. Persistence
        API->>DB: Save Final Transcript and Translations

        Note over Listener, WS: 5. Teardown
        Listener->>API: Disable Captions (STOMP Unsubscribe)
        API->>API: Active Subscribers to 0 (grace period ends)
        API-->>Speaker: STOMP Broadcast (captionsNeeded false)
        Speaker->>WS: Stop streaming and Close WS
    ```
    
  ## Implementation Phases

  ### Phase 1: Language Preferences Foundation

  - Add backend endpoint to save/clear current user sign/spoken language preferences.
  - Validate language type.
  - Add frontend service/types and /home/settings/language.
  - Include saved language defaults in LiveKit token response/participant metadata.
  - Verification:
      - Backend compile.
      - Frontend build.
      - Manual save/clear check.

  ### Phase 2: Meeting UI Language Setup

  - Add in-meeting language settings modal.
  - Add “Remember my choice” behavior:
      - checked: save to DB and apply immediately;
      - unchecked: apply only for the current meeting.

  - Caption button flow:
      - if spoken language exists, allow captions;
      - if missing, open language setup first;
      - block captions until spoken language is selected.

  - Update LiveKit participant metadata when in-meeting language changes.
  - Verification:
      - Frontend build.
      - Manual check for remembered vs temporary choices.

  ### Phase 3: Caption Subscription State and Demand Signaling

  - Add backend caption subscription state per meeting/user:
      - active/inactive;
      - target spoken language;
      - user identity;
      - last updated timestamp.

  - Add STOMP endpoints:
      - /app/meeting/{code}/captions/subscribe
      - /app/meeting/{code}/captions/unsubscribe
      - subscribe/update must be idempotent and safe on reconnect.

  - Add per-user delivery queue:
      - /user/queue/meeting/{code}/captions.

  - Add room-wide caption demand broadcast:
      - captionsNeeded=true when active subscriber count transitions 0 -> 1.
      - captionsNeeded=false only after count remains 0 for a 2-3 second grace period.
      - Cancel pending false broadcast if a new subscriber joins during the grace period.

  - Frontend:
      - when captions are enabled, send subscribe with current spoken language;
      - when disabled, send unsubscribe;
      - on STOMP reconnect, re-subscribe if captions are still enabled;
      - listen for captionsNeeded events but do not stream audio yet.

  - Minimal display:
      - Add a simple captions panel event handler that can render caption queue events.
      - Use backend-generated test/system caption events only, not microphone audio yet.

  - Verification:
      - Backend unit tests for subscriber count transitions and grace period.
      - Frontend build.
      - Manual check: enabling captions from multiple users does not incorrectly turn demand off.

  ### Phase 4: Audio WebSocket Contract Spike

  - Validate the audio transport before committing the final endpoint contract.
  - Determine:
      - whether target STT providers need continuous streams or accept chunked frames;
      - whether browser MediaRecorder Opus/WebM chunks are acceptable;
      - whether backend must transcode to PCM;
      - required sample rate/channel count;
      - how to handle silence, reconnects, and mid-utterance gaps;
      - whether each speaker should have one continuous session or repeated short sessions.

  - Decide and document final audio contract:
      - endpoint path;
      - auth method;
      - message framing;
      - session start payload;
      - chunk payload;
      - session end payload;
      - reconnect behavior;
      - max chunk size/rate limits.

  - Recommended default contract:
      - native WebSocket endpoint /ws/captions/audio;
      - authenticate with short-lived caption session token issued over authenticated REST/STOMP, not raw JWT in query;
      - first client message is JSON session metadata:
          - meetingCode
          - speakerUserId
          - spokenLanguageCode
          - clientSessionId
          - mimeType
          - sampleRate if known

      - subsequent messages are binary audio chunks.

  - Verification:
      - small local spike proving browser chunk capture and server receipt/reassembly.
      - document provider constraints before implementation.

  ### Phase 5: Audio Streaming and Mock Caption Provider

  - Implement the finalized native audio WebSocket.
  - Backend validates:
      - caption session token;
      - authenticated user;
      - meeting membership;
      - meeting is active/joinable;
      - speaker identity matches token/user.

  - Frontend starts streaming microphone audio only when:
      - local mic is enabled;
      - meeting is connected;
      - backend says captionsNeeded=true.

  - Frontend stops streaming when:
      - mic is muted;
      - meeting ends;
      - LiveKit disconnects;
      - backend says captionsNeeded=false;
      - audio WebSocket errors.

  - Add provider-agnostic interfaces:
      - streaming speech-to-text adapter;
      - translation adapter.

  - Implement mock STT/translation adapter:
      - accepts spoken language hint;
      - emits interim events at realistic cadence;
      - emits final events after simulated silence;
      - supports deterministic AR/EN output for tests;
      - simulates multi-speaker fan-out.

  - Backend caption event flow:
      - receive source transcript event;
      - compute active target languages;
      - translate once per unique target language;
      - pass through when source language equals target language;
      - broadcast per-user caption payload.

  - Verification:
      - backend tests for auth/session rejection;
      - mock adapter tests;
      - frontend build;
      - manual end-to-end test with mock captions.

  ### Phase 6: Caption Persistence

  - Update Caption model from batch JSON segments to utterance-level final records:
      - meeting;
      - speaker;
      - source language;
      - original text;
      - translations JSON map;
      - startedAt/endedAt/generatedAt;
      - optional confidence/provider segment id.

  - Persist final segments only.
  - Interim captions remain transient.
  - Translation persistence policy:
      - persist original text plus translations generated for active target languages at the time of the utterance.
      - transcript retrieval returns available translations.
      - future on-demand translation can be added later if a requested language was not active during the meeting.

  - Update caption DTOs/repository queries for transcript retrieval.
  - Verification:
      - final-only persistence tests;
      - transcript query tests;
      - existing caption DTO compatibility check.

  ### Phase 7: Caption Display Polish

  - Upgrade the minimal captions panel:
      - speaker name;
      - translated text in viewer’s spoken language;
      - optional source language label;
      - interim row updates in place;
      - final row replacement;
      - bounded rolling list to avoid memory growth.

  - Add reconnect handling:
      - if captions were enabled, re-subscribe after STOMP reconnect;
      - if captionsNeeded=true and mic is enabled, restart audio streaming.

  - Optional:
      - transcript/history view using saved final captions.

  - Verification:
      - frontend build;
      - manual mobile/desktop caption panel checks;
      - no overlap with video controls/sidebar.

  ### Phase 8: Full Verification

  - Backend:
      - language preference save/clear/type validation;
      - caption subscription routing;
      - subscriber count transitions and grace period;
      - same-language passthrough;
      - multi-language fan-out;
      - STT hint passthrough;
      - auth and meeting-access checks;
      - final-only persistence.

  - Frontend:
      - missing spoken language prompt;
      - temporary language choice;
      - remembered language choice;
      - settings form full replacement behavior;
      - reconnect re-subscribe;
      - muted users do not stream audio;
      - rolling caption display.

  - Acceptance:
      - Arabic speaker to English listener shows English captions.
      - English speaker to Arabic listener shows Arabic captions.
      - Arabic speaker sees Arabic captions when their target spoken language is Arabic.
      - Last subscriber leaving and new subscriber joining during grace period does not flicker captionsNeeded=false.

  ## Assumptions

  - V1 supports speech-to-text captions only.
  - Sign language preference is stored and editable but not used in caption processing yet.
  - Arabic target is Modern Standard Arabic for v1; dialect handling is out of scope.
  - Real STT/translation provider is selected after the audio contract spike.
  - Mock adapter must be deterministic enough for timing, reconnect, fan-out, and persistence tests.
  - Backend caption subscription state remains the source of truth for active target languages.