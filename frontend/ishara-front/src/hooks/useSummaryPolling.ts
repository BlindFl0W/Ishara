import { useEffect, useRef, useState, useCallback } from 'react';
import { meetingService } from '../services/meeting.service';
import type { SummaryResponse } from '../types/meeting.types';

const POLL_INTERVAL_MS = 3000;

interface UseSummaryPollingResult {
  summary: SummaryResponse | null;
  isPolling: boolean;
  error: string | null;
  stopPolling: () => void;
}

/**
 * Polls GET /meetings/{code}/summary every 3s until the status is COMPLETED or FAILED.
 * An error (e.g. no summary exists for this meeting) stops polling and is surfaced via `error`.
 * Mirrors {@link useTranslationPolling}.
 */
export function useSummaryPolling(code: string | null): UseSummaryPollingResult {
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [isPolling, setIsPolling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setIsPolling(false);
  }, []);

  useEffect(() => {
    if (!code) {
      stopPolling();
      return;
    }

    queueMicrotask(() => {
      setIsPolling(true);
      setError(null);
    });

    const poll = async () => {
      try {
        const result = await meetingService.getSummary(code);
        setSummary(result);
        if (result.status === 'COMPLETED' || result.status === 'FAILED') {
          stopPolling();
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load the summary');
        stopPolling();
      }
    };

    poll();
    intervalRef.current = setInterval(poll, POLL_INTERVAL_MS);

    return () => {
      stopPolling();
    };
  }, [code, stopPolling]);

  return { summary, isPolling, error, stopPolling };
}
