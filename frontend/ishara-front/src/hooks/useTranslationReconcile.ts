import { useEffect, useState } from 'react';
import { translationService } from '../services/translation.service';
import type { TranslationResponse } from '../types/translation.types';

/**
 * Fallback reconciliation for the WS-first status flow. Fetches GET /translations/{id} **once**
 * when the tracked id is set (mount/resume) and again whenever `reconnectEpoch` changes (a STOMP
 * (re)connect) — to catch a status push that may have been missed while disconnected. There is no
 * polling loop; the WebSocket push (see TranslationLiveContext) is the primary channel.
 */
export function useTranslationReconcile(
  translationId: number | null,
  reconnectEpoch: number,
): TranslationResponse | null {
  const [translation, setTranslation] = useState<TranslationResponse | null>(null);

  useEffect(() => {
    if (translationId == null) {
      setTranslation(null);
      return;
    }
    let cancelled = false;
    translationService
      .getTranslation(translationId)
      .then(result => { if (!cancelled) setTranslation(result); })
      .catch(() => { /* WS is primary — ignore transient reconcile errors */ });
    return () => { cancelled = true; };
  }, [translationId, reconnectEpoch]);

  return translation;
}
