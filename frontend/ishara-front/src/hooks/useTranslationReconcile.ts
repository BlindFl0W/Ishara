import { useEffect, useState } from 'react';
import { translationService } from '../services/translation.service';
import type { TranslationResponse } from '../types/translation.types';

/**
 * Fallback reconciliation for the WS-first status flow. Fetches GET /translations/{id} **once**
 * per tracked id when the set of ids changes (mount/resume) and again whenever `reconnectEpoch`
 * changes (a STOMP (re)connect) — to catch a status push that may have been missed while
 * disconnected. There is no polling loop; the WebSocket push (see TranslationLiveContext) is the
 * primary channel.
 *
 * Returns a map keyed by translation id. The ids are joined into a stable key so the effect only
 * refires when the actual set of ids (or the reconnect epoch) changes, not on every array identity.
 */
export function useTranslationReconcile(
  translationIds: number[],
  reconnectEpoch: number,
): Record<number, TranslationResponse> {
  const [byId, setById] = useState<Record<number, TranslationResponse>>({});
  const idsKey = translationIds.join(',');

  useEffect(() => {
    if (translationIds.length === 0) {
      setById({});
      return;
    }
    let cancelled = false;
    translationIds.forEach(id => {
      translationService
        .getTranslation(id)
        .then(result => {
          if (!cancelled) setById(prev => ({ ...prev, [id]: result }));
        })
        .catch(() => { /* WS is primary — ignore transient reconcile errors */ });
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, reconnectEpoch]);

  return byId;
}
