package com.ss.isharaback.dto.webrtc;

public enum SignalType {
    // Connection signals
    JOIN,
    LEAVE,

    // WebRTC signals
    OFFER,
    ANSWER,
    ICE_CANDIDATE,

    // Meeting control
    PARTICIPANT_JOINED,
    PARTICIPANT_LEFT,

    // Media control
    MUTE_AUDIO,
    UNMUTE_AUDIO,
    MUTE_VIDEO,
    UNMUTE_VIDEO,

    // Error
    ERROR
}
