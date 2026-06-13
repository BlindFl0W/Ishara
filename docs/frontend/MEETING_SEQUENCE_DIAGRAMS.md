# Meeting Events Sequence Diagrams

This document outlines the detailed sequence of events that occur during the lifecycle of an Ishara meeting, from its creation to its termination, including participant presence and the waiting room (admission/denial) flow.

## 1. Meeting Creation

This flow describes how a host creates a new meeting (instant or scheduled) from the dashboard or UI.

```mermaid
sequenceDiagram
    autonumber
    actor Host
    participant UI as Dashboard / App
    participant API as Backend - Spring Boot
    participant DB as Database
    
    Host->>UI: Clicks "Create Meeting" (Instant/Scheduled)
    UI->>API: POST /meetings/instant (or /scheduled)
    API->>DB: Insert new meeting record
    DB-->>API: Meeting saved successfully
    API-->>UI: Return Meeting Code & Details
    UI->>Host: Display Meeting URL & Join Option
```

## 2. Participant Join (Open Access)

This flow occurs when a participant joins a meeting that has `accessType: open` or if the user is a known participant/host who bypasses the waiting room.

```mermaid
sequenceDiagram
    autonumber
    actor Participant
    participant Lobby as JoinMeeting.tsx - Pre-join
    participant App as MeetingRoom.tsx
    participant API as Backend - Spring Boot
    participant SFU as LiveKit SFU
    
    Participant->>Lobby: Select Mic/Cam & Click "Join"
    Lobby->>API: GET /meetings/{code}/token (livekitService.getToken)
    API-->>Lobby: Returns Token & LiveKit URL (Status: JOINED)
    Lobby->>App: Navigate to MeetingRoom with LiveKit token
    App->>SFU: Connect to room via Room.connect(url, token)
    SFU-->>App: Connected successfully
    App->>API: Connect to STOMP WebSocket (Chat & Events)
    App->>SFU: Publish local Tracks (Mic/Cam)
```

## 3. Admission and Denial (Waiting Room Flow)

This flow occurs when a meeting has `accessType: admit_first` and a participant attempts to join. The participant enters a waiting state until a host explicitly admits or denies them.

```mermaid
sequenceDiagram
    autonumber
    actor Participant
    participant Lobby as JoinMeeting.tsx
    participant API as Backend - Spring Boot
    participant STOMP as STOMP Broker
    participant HostApp as Host MeetingRoom.tsx
    actor Host
    
    Participant->>Lobby: Select Mic/Cam & Click "Join"
    Lobby->>API: GET /meetings/{code}/token
    API-->>Lobby: Returns Status: WAITING
    Lobby->>Participant: Show "Waiting for host to admit you"
    Lobby->>STOMP: Connect to Waiting Room STOMP topic
    API->>STOMP: Publish PARTICIPANT_WAITING (Internal Backend Trigger)
    STOMP->>HostApp: Receive PARTICIPANT_WAITING event
    HostApp->>Host: Display user in pending participants list
    
    alt Host Admits Participant
        Host->>HostApp: Click "Admit"
        HostApp->>API: POST /meetings/{code}/participants/{id}/admit (admit: true)
        API->>STOMP: Publish PARTICIPANT_ADMITTED
        STOMP->>Lobby: Receive PARTICIPANT_ADMITTED
        Lobby->>API: Retry GET /meetings/{code}/token
        API-->>Lobby: Returns Token & LiveKit URL (Status: JOINED)
        Lobby->>Participant: Navigate to MeetingRoom
    else Host Denies Participant
        Host->>HostApp: Click "Deny"
        HostApp->>API: POST /meetings/{code}/participants/{id}/admit (admit: false)
        API->>STOMP: Publish PARTICIPANT_DENIED
        STOMP->>Lobby: Receive PARTICIPANT_DENIED
        Lobby->>Participant: Show "Denied" message & Disconnect STOMP
    end
```

## 4. Participant Leaves

This flow outlines what happens when a user voluntarily leaves the meeting, or loses connection, and how the rest of the participants are notified.

```mermaid
sequenceDiagram
    autonumber
    actor Participant
    participant App as MeetingRoom.tsx
    participant SFU as LiveKit SFU
    participant OtherApp as Other Participants App
    participant STOMP as STOMP Broker
    
    Participant->>App: Clicks "Leave Meeting"
    App->>SFU: Room.disconnect()
    SFU-->>App: Disconnected
    App->>STOMP: Disconnect WebSocket
    App->>Participant: Redirect to Dashboard
    SFU->>OtherApp: Broadcast RoomEvent.ParticipantDisconnected
    OtherApp->>OtherApp: Remove participant from UI grid
```

## 5. Room Ending (by Host)

This flow defines the sequence when a host decides to terminate the entire meeting for everyone.

```mermaid
sequenceDiagram
    autonumber
    actor Host
    participant App as MeetingRoom.tsx - Host
    participant API as Backend - Spring Boot
    participant STOMP as STOMP Broker
    participant OtherApp as MeetingRoom.tsx or Join Lobby
    participant SFU as LiveKit SFU
    
    Host->>App: Clicks "End Meeting"
    App->>API: POST /meetings/{code}/end
    API->>STOMP: Publish MEETING_ENDED event to all subscribers
    API-->>App: Success Response
    STOMP->>OtherApp: Receive MEETING_ENDED (via STOMP)
    OtherApp->>OtherApp: Show "Meeting has ended" message
    OtherApp->>SFU: Room.disconnect()
    OtherApp->>STOMP: Disconnect WebSocket
    OtherApp->>OtherApp: Redirect to Dashboard (after countdown)
    API->>SFU: Terminate LiveKit Room (Optional Backend cleanup)
```