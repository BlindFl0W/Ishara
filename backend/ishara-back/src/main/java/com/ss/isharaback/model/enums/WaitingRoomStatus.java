package com.ss.isharaback.model.enums;

/**
 * Tracks a participant's admission status when the meeting has the waiting room enabled.
 * <p>
 * When {@code waitingRoomEnabled = false}, all participants are automatically
 * set to {@code ADMITTED} on join.
 */
public enum WaitingRoomStatus {

    /**
     * Participant has requested to join but the host has not yet admitted them.
     * They see the lobby screen; no LiveKit token is issued yet.
     */
    PENDING,

    /**
     * Host has admitted the participant. A LiveKit token will be issued
     * and the participant can connect to the SFU room.
     */
    ADMITTED,

    /**
     * Host has denied the participant entry.
     * They are shown a rejection screen and cannot join.
     */
    DENIED
}
