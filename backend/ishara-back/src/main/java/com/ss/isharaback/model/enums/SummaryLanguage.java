package com.ss.isharaback.model.enums;

/**
 * Target output language a host picks for a meeting summary. Each transcript segment is converted
 * to this language (per its own source language) before summarizing.
 *
 * <ul>
 *   <li>{@code AR} — Modern Standard Arabic.</li>
 *   <li>{@code EN} — English.</li>
 * </ul>
 */
public enum SummaryLanguage {
    AR,
    EN
}
