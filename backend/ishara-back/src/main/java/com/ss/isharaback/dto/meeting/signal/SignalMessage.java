package com.ss.isharaback.dto.meeting.signal;

import com.ss.isharaback.model.enums.SignalType;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * WebRTC signaling message relayed between peers via the STOMP broker.
 * The payload is kept as an opaque Object to support both SDP strings (offer/answer)
 * and ICE candidate objects without additional deserialization.
 *
 * Flow: Sender → /app/meeting/{code}/signal → backend → /user/queue/meeting/signal (target)
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SignalMessage {

    @NotNull(message = "Signal type is required")
    private SignalType type;

    /**
     * User ID of the intended recipient of this signal.
     */
    @NotNull(message = "Target user ID is required")
    private Long targetUserId;

    /**
     * The signaling payload: SDP string for OFFER/ANSWER, ICE candidate object
     * for ICE_CANDIDATE. Kept opaque so the backend simply relays it.
     */
    private Object payload;

    /**
     * Populated by the backend (not the sender) so the receiver knows who sent the signal.
     */
    private Long senderUserId;
}
