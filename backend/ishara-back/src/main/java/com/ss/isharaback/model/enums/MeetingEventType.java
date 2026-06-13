package com.ss.isharaback.model.enums;

/**
 * STOMP event types broadcast over WebSocket.
 * <p>
 * Note: Participant join/leave and meeting-end are handled natively by the
 * LiveKit client SDK (useParticipants hook, Room.Disconnected event) and
 * do NOT need STOMP broadcasting.
 * <p>
 * STOMP is kept exclusively for:
 * 1. Chat messages (persistence to DB)
 * 2. Waiting room signals (user not yet connected to LiveKit)
 */
public enum MeetingEventType {

    // ── Chat ─────────────────────────────────────────────────────────────────
    CHAT_MESSAGE,

    // ── Waiting room (STOMP only — participant not in LiveKit yet) ────────────
    /** Host receives this when a participant enters the waiting room. */
    PARTICIPANT_WAITING,

    /** Waiting participant receives this when host admits them. */
    PARTICIPANT_ADMITTED,

    /** Waiting participant receives this when host denies them. */
    PARTICIPANT_DENIED,

    /** Waiting participant receives this when the meeting ends. */
    MEETING_ENDED
}
