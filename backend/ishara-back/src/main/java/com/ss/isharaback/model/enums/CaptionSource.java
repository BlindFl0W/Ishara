package com.ss.isharaback.model.enums;

/**
 * Where a persisted {@link com.ss.isharaback.model.Caption} row came from.
 *
 * <ul>
 *   <li>{@code ASR} — speech recognition (caption agent: English / Egyptian).</li>
 *   <li>{@code SLR} — sign-language recognition (sign agent: ArSL → MSA Arabic text).</li>
 * </ul>
 *
 * The two share one {@code captions} table so the meeting-summary pipeline can read a single,
 * time-ordered transcript that represents both hearing and deaf participants.
 */
public enum CaptionSource {
    ASR,
    SLR
}
