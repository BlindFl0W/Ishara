import { useEffect, useRef, useState, useCallback } from 'react';
import { translationService } from '../services/translation.service';
import type { TranslationResponse } from '../types/translation.types';

const POLL_INTERVAL_MS = 3000;

interface UseTranslationPollingResult {
  translation: TranslationResponse | null;
  isPolling: boolean;
  error: string | null;
  stopPolling: () => void;
}

/**
 * Polls GET /translations/{id} every 3 seconds until the status
 * is COMPLETED or FAILED. Automatically cleans up on unmount.
 */
export function useTranslationPolling(translationId: number | null): UseTranslationPollingResult {
  const [translation, setTranslation] = useState<TranslationResponse | null>(null);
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
    if (!translationId) {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      queueMicrotask(() => setIsPolling(false));
      return;
    }

    queueMicrotask(() => {
      setIsPolling(true);
      setError(null);
    });

    const poll = async () => {
      try {
        const result = await translationService.getTranslation(translationId);
        setTranslation(result);

        if (result.status === 'COMPLETED' || result.status === 'FAILED') {
          stopPolling();
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to check translation status');
        stopPolling();
      }
    };

    // Immediate first poll
    poll();

    // Then poll every POLL_INTERVAL_MS
    intervalRef.current = setInterval(poll, POLL_INTERVAL_MS);

    return () => {
      stopPolling();
    };
  }, [translationId, stopPolling]);

  return { translation, isPolling, error, stopPolling };
}
