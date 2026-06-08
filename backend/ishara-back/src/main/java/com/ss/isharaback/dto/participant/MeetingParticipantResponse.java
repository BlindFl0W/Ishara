package com.ss.isharaback.dto.participant;

import com.ss.isharaback.dto.user.UserSummaryResponse;
import com.ss.isharaback.model.enums.ParticipantRole;
import com.ss.isharaback.model.enums.WaitingRoomStatus;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.OffsetDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class MeetingParticipantResponse {

    private Long participantId;
    private String participantName;
    private UserSummaryResponse user;
    private ParticipantRole role;
    private OffsetDateTime joinedAt;
    private OffsetDateTime leftAt;

    // ── LiveKit session identifiers ────────────────────────────────────────────
    /** The identity string used by LiveKit (= userId as String). */
    private String livekitIdentity;

    /** The LiveKit Participant SID for this session. */
    private String livekitParticipantSid;

    /** Why the participant disconnected (null if still active). */
    private String disconnectReason;

    // ── Waiting room ───────────────────────────────────────────────────────────
    /** PENDING, ADMITTED, or DENIED. Used by the host's lobby panel. */
    private WaitingRoomStatus waitingRoomStatus;
}
