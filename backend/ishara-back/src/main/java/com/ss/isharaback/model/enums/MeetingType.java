package com.ss.isharaback.model.enums;

public enum MeetingType {
    INSTANT,    // starts immediately; host skips greenroom
    LATER,      // created for later; starts when host clicks "Start Now"
    SCHEDULED   // has a scheduled start/end time
}