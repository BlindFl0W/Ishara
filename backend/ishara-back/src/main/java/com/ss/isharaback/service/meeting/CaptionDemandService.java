package com.ss.isharaback.service.meeting;

import com.ss.isharaback.service.LiveKitService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

/**
 * Tracks live-caption demand per meeting and drives the room-level {@code captionsActive} flag
 * the caption agent reads to decide whether to run ASR.
 *
 * <p>Each client that opens its captions panel sends a STOMP {@code captions/subscribe}; closing
 * it (or disconnecting) sends {@code captions/unsubscribe}. We key subscribers by STOMP session id
 * so multiple tabs of the same user are counted independently and a dropped socket cleans itself up.
 *
 * <ul>
 *   <li><b>0 → 1 subscriber:</b> flip {@code captionsActive=true} immediately so captions start fast.</li>
 *   <li><b>1 → 0 subscribers:</b> clear after a short grace period, canceled if anyone re-subscribes,
 *       so a quick close/reopen (or a reconnect) does not flap the agent on and off.</li>
 * </ul>
 *
 * <p>There is a second, independent demand source: a <b>summary hold</b>. When the host enables
 * meeting summarization we must capture a full transcript regardless of who is watching, so a hold
 * keeps {@code captionsActive=true} even with zero subscribers. Crucially this only makes the agent
 * <i>run and persist</i> ASR — it does not touch any participant's {@code captionsOpen} flag, so
 * captions are still delivered only to people who actually opened them. {@code captionsActive} is on
 * while {@code subscribers > 0 OR a summary hold exists}; it clears only when both are absent.
 *
 * <p>All mutating methods are {@code synchronized} on this singleton so the subscriber sets, the
 * summary holds, the pending-clear timers, and the resulting LiveKit writes stay consistent across
 * the STOMP and scheduler threads.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class CaptionDemandService {

    /** Delay before clearing captionsActive once the last subscriber leaves. */
    private static final long GRACE_SECONDS = 3;

    private final LiveKitService liveKitService;

    /** meeting code -> set of STOMP session ids currently watching captions. */
    private final Map<String, Set<String>> subscribers = new ConcurrentHashMap<>();
    /** meeting codes with an active summary hold (host enabled summarization). */
    private final Set<String> summaryHolds = ConcurrentHashMap.newKeySet();
    /** meeting code -> pending grace-period clear, if any. */
    private final Map<String, ScheduledFuture<?>> pendingClears = new ConcurrentHashMap<>();

    private final ScheduledExecutorService scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "caption-demand-grace");
        t.setDaemon(true);
        return t;
    });

    /** A client opened its captions panel. Enables captioning on the first subscriber. */
    public synchronized void subscribe(String code, String sessionId) {
        boolean wasActive = isActive(code);
        Set<String> set = subscribers.computeIfAbsent(code, k -> new HashSet<>());
        set.add(sessionId);
        cancelPendingClear(code);
        if (!wasActive) {
            liveKitService.setRoomCaptionsActive(code, true);
        }
        log.debug("[captions] subscribe session={} meeting={} ({} watching)", sessionId, code, set.size());
    }

    /**
     * Host enabled summarization for a meeting: pin {@code captionsActive=true} for the whole
     * meeting so a full transcript is captured even with zero caption viewers.
     */
    public synchronized void holdForSummary(String code) {
        boolean wasActive = isActive(code);
        summaryHolds.add(code);
        cancelPendingClear(code);
        if (!wasActive) {
            liveKitService.setRoomCaptionsActive(code, true);
        }
        log.debug("[captions] summary hold added meeting={}", code);
    }

    /**
     * Release a meeting's summary hold (host disabled it, or the meeting ended). Captioning stays on
     * if anyone is still watching; otherwise it clears after the usual grace period.
     */
    public synchronized void releaseSummaryHold(String code) {
        if (!summaryHolds.remove(code)) {
            return;
        }
        log.debug("[captions] summary hold released meeting={}", code);
        Set<String> set = subscribers.get(code);
        if (set == null || set.isEmpty()) {
            scheduleClear(code);
        }
    }

    /** A client closed its captions panel. Schedules a graced clear when the last one leaves. */
    public synchronized void unsubscribe(String code, String sessionId) {
        Set<String> set = subscribers.get(code);
        if (set == null || !set.remove(sessionId)) {
            return;
        }
        log.debug("[captions] unsubscribe session={} meeting={} ({} watching)", sessionId, code, set.size());
        if (set.isEmpty()) {
            scheduleClear(code);
        }
    }

    /** Drop a disconnected session from every meeting so a closed tab never pins captions on. */
    @EventListener
    public void onSessionDisconnect(SessionDisconnectEvent event) {
        removeSession(event.getSessionId());
    }

    synchronized void removeSession(String sessionId) {
        for (String code : List.copyOf(subscribers.keySet())) {
            Set<String> set = subscribers.get(code);
            if (set != null && set.remove(sessionId) && set.isEmpty()) {
                scheduleClear(code);
            }
        }
    }

    private void scheduleClear(String code) {
        cancelPendingClear(code);
        pendingClears.put(code, scheduler.schedule(() -> clearIfEmpty(code), GRACE_SECONDS, TimeUnit.SECONDS));
    }

    private synchronized void clearIfEmpty(String code) {
        pendingClears.remove(code);
        // A summary hold keeps transcription on regardless of viewers.
        if (summaryHolds.contains(code)) {
            return;
        }
        Set<String> set = subscribers.get(code);
        if (set == null || set.isEmpty()) {
            subscribers.remove(code);
            liveKitService.setRoomCaptionsActive(code, false);
        }
    }

    /** Captioning is active while anyone is watching OR a summary hold is in place. */
    private boolean isActive(String code) {
        if (summaryHolds.contains(code)) {
            return true;
        }
        Set<String> set = subscribers.get(code);
        return set != null && !set.isEmpty();
    }

    private void cancelPendingClear(String code) {
        ScheduledFuture<?> existing = pendingClears.remove(code);
        if (existing != null) {
            existing.cancel(false);
        }
    }
}
