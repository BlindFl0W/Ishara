package com.ss.isharaback.model.enums;

public enum MeetingStatus {
    READY,       // meeting created, can be started anytime (was CREATED)
    SCHEDULED,   // meeting has a future scheduled start time
    ACTIVE,      // meeting is currently live
    ENDED,
    CANCELED
}
