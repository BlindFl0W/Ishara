import { useCallback, useEffect, useMemo, useRef } from 'react';
import { translationService } from '../../../services/translation.service';
import { useTranslation } from '../../../contexts/TranslationContext';
import { useTranslationLive } from '../../../contexts/TranslationLiveContext';
import { useTranslationReconcile } from '../../../hooks/useTranslationReconcile';
import { resolveVideoContentType } from '../uploadFormats';
import { getVideoDuration } from '../../../utils/videoUtils';
import { IN_PROGRESS_STATUSES } from '../../../types/translation.types';
import type { TranslationResponse, TranslationStatus, UploadEntry } from '../../../types/translation.types';

/** Max non-terminal translations per user — mirrors backend `translation.quota.max-concurrent`. */
const MAX_IN_FLIGHT = 3;

const TERMINAL_STATUSES: TranslationStatus[] = ['COMPLETED', 'FAILED', 'CANCELLED'];
const isTerminal = (s: TranslationStatus | undefined | null) =>
  s != null && TERMINAL_STATUSES.includes(s);

function makeEntry(file: File): UploadEntry {
  return {
    localId: crypto.randomUUID(),
    file,
    title: file.name,
    translationId: null,
    phase: 'ready',
    uploadProgress: 0,
    error: null,
    sourceLanguageCode: null,
    targetLanguageCode: null,
    localStatus: null,
  };
}

/** The single entry the main container should detail, given the current focus and queue state. */
function resolveFocus(entries: UploadEntry[], focusedId: string | null): UploadEntry | null {
  if (focusedId) {
    const picked = entries.find(e => e.localId === focusedId);
    if (picked) return picked;
  }
  return (
    entries.find(e => e.phase === 'uploading' || e.phase === 'committing') ??
    entries.find(e => e.phase === 'tracking') ??
    entries.find(e => e.phase === 'pending') ??
    entries.find(e => e.phase === 'ready') ??
    entries[entries.length - 1] ??
    null
  );
}

/**
 * Owns the multi-file upload queue: appending files, releasing them with the Start button, the
 * scheduler that keeps at most {@link MAX_IN_FLIGHT} entries in-flight (init → PUT → commit), and
 * the per-entry cancel / retry / remove handlers. Live status comes from TranslationLiveContext
 * (WS-first) with a one-shot reconcile fallback; this hook only orchestrates and derives view state.
 */
export function useUploadQueue() {
  const { entries, setEntries, focusedId, setFocusedId, reset } = useTranslation();
  const { statusById, connectionEpoch } = useTranslationLive();

  // Keep a ref to the latest entries for imperative handlers (avoids stale closures).
  const entriesRef = useRef(entries);
  useEffect(() => { entriesRef.current = entries; }, [entries]);

  // localIds currently being processed by the scheduler — guards against double-start.
  const processingRef = useRef<Set<string>>(new Set());

  // ── Reconcile fallback (one GET per tracked id on mount/reconnect) ────────
  const trackedIds = useMemo(
    () => entries.filter(e => e.phase === 'tracking' && e.translationId != null)
      .map(e => e.translationId as number),
    [entries],
  );
  const reconciledById = useTranslationReconcile(trackedIds, connectionEpoch);

  // Merged live status for an entry: WS push > local snapshot > reconcile fetch.
  const statusFor = useCallback((entry: UploadEntry): TranslationResponse | null => {
    const id = entry.translationId;
    if (id == null) return entry.localStatus;
    return statusById[id] ?? entry.localStatus ?? reconciledById[id] ?? null;
  }, [statusById, reconciledById]);

  const updateEntry = useCallback((localId: string, patch: Partial<UploadEntry>) => {
    setEntries(prev => prev.map(e => (e.localId === localId ? { ...e, ...patch } : e)));
  }, [setEntries]);

  // ── Process one entry: init → PUT → commit ───────────────────────────────
  const processEntry = useCallback(async (entry: UploadEntry) => {
    if (!entry.file) {
      updateEntry(entry.localId, { phase: 'error', error: 'File is no longer available. Please re-add it.' });
      return;
    }
    updateEntry(entry.localId, { phase: 'uploading', uploadProgress: 0, error: null });
    try {
      const contentType = resolveVideoContentType(entry.file);

      const init = await translationService.initUpload({
        filename: entry.file.name,
        sizeBytes: entry.file.size,
        contentType,
        sourceLanguageCode: entry.sourceLanguageCode ?? '',
        targetLanguageCode: entry.targetLanguageCode ?? '',
        videoTitle: entry.title || entry.file.name,
      });
      updateEntry(entry.localId, { translationId: init.translationId });

      await translationService.uploadToPresigned(init.uploadUrl, entry.file, contentType, evt => {
        if (evt.total) updateEntry(entry.localId, { uploadProgress: Math.round((evt.loaded * 100) / evt.total) });
      });
      updateEntry(entry.localId, { uploadProgress: 100, phase: 'committing' });

      const committed = await translationService.commitUpload(init.translationId);
      updateEntry(entry.localId, { phase: 'tracking', translationId: committed.translationId, localStatus: committed });
    } catch (err) {
      updateEntry(entry.localId, {
        phase: 'error',
        error: err instanceof Error ? err.message : 'Upload failed. Please try again.',
      });
    }
  }, [updateEntry]);

  // ── Scheduler: fill open slots with pending entries ───────────────────────
  useEffect(() => {
    const activeCount = entries.filter(e =>
      e.phase === 'uploading' || e.phase === 'committing' ||
      (e.phase === 'tracking' && IN_PROGRESS_STATUSES.includes(statusFor(e)?.status ?? 'PROCESSING')),
    ).length;
    if (activeCount >= MAX_IN_FLIGHT) return;

    const next = entries.find(e => e.phase === 'pending' && !processingRef.current.has(e.localId));
    if (!next) return;

    processingRef.current.add(next.localId);
    void processEntry(next).finally(() => processingRef.current.delete(next.localId));
  }, [entries, statusById, reconciledById, statusFor, processEntry]);

  // ── Move tracking entries to terminal `done` when their status finalizes ──
  useEffect(() => {
    setEntries(prev => {
      let changed = false;
      const next = prev.map(e => {
        if (e.phase !== 'tracking' || e.translationId == null) return e;
        const s = statusById[e.translationId] ?? e.localStatus ?? reconciledById[e.translationId];
        if (s && isTerminal(s.status)) { changed = true; return { ...e, phase: 'done' as const }; }
        return e;
      });
      return changed ? next : prev;
    });
  }, [statusById, reconciledById, setEntries]);

  // ── Public handlers ──────────────────────────────────────────────────────
  const addFiles = useCallback(async (files: File[], onError?: (msg: string) => void) => {
    if (files.length === 0) return;
    
    let rejectedCount = 0;
    const validEntries: UploadEntry[] = [];
    
    for (const file of files) {
      try {
        const duration = await getVideoDuration(file);
        if (duration > 360) {
          rejectedCount++;
          continue;
        }
      } catch (err) {
        console.warn('Could not validate video duration:', err);
        // If we can't parse it locally, let it proceed to the backend
      }
      validEntries.push(makeEntry(file));
    }
    
    if (rejectedCount > 0 && onError) {
      onError(`${rejectedCount} file${rejectedCount > 1 ? 's' : ''} skipped — exceeds 6-minute duration limit.`);
    }
    
    if (validEntries.length > 0) {
      setEntries(prev => [...prev, ...validEntries]);
    }
  }, [setEntries]);

  /** Release every `ready` entry into the scheduler with the chosen batch languages. */
  const startQueue = useCallback((sourceLanguageCode: string, targetLanguageCode: string) => {
    setEntries(prev => prev.map(e =>
      e.phase === 'ready'
        ? { ...e, phase: 'pending' as const, sourceLanguageCode, targetLanguageCode, error: null }
        : e));
  }, [setEntries]);

  const setEntryTitle = useCallback((localId: string, title: string) => {
    updateEntry(localId, { title });
  }, [updateEntry]);

  const cancel = useCallback(async (localId: string) => {
    const entry = entriesRef.current.find(e => e.localId === localId);
    if (!entry) return;
    const id = entry.translationId;
    // Mark terminal locally right away; a late status push is harmless once the phase is `done`.
    updateEntry(localId, { phase: 'done' });
    if (id != null) {
      try { await translationService.cancelTranslation(id); } catch { /* may have already finished */ }
    }
  }, [updateEntry]);

  const retry = useCallback(async (localId: string) => {
    const entry = entriesRef.current.find(e => e.localId === localId);
    if (!entry) return;
    
    // Do not retry if the file was rejected for being too long
    const currentError = entry.error || entry.localStatus?.errorMessage;
    if (currentError && currentError.includes('too long')) {
      return;
    }

    if (entry.translationId != null) {
      // Worker failure on an existing row — re-enqueue without re-uploading.
      try {
        const updated = await translationService.retryTranslation(entry.translationId);
        updateEntry(localId, { phase: 'tracking', error: null, localStatus: updated });
      } catch (err) {
        updateEntry(localId, { phase: 'error', error: err instanceof Error ? err.message : 'Retry failed.' });
      }
    } else if (entry.file) {
      // Client-side failure before init — re-release to re-run init → PUT → commit.
      updateEntry(localId, { phase: 'pending', error: null, uploadProgress: 0 });
    } else {
      updateEntry(localId, { phase: 'error', error: 'File is no longer available. Please re-add it.' });
    }
  }, [updateEntry]);

  const remove = useCallback((localId: string) => {
    setEntries(prev => prev.filter(e => e.localId !== localId));
    if (focusedId === localId) setFocusedId(null);
  }, [setEntries, focusedId, setFocusedId]);

  // ── Derived view state ───────────────────────────────────────────────────
  const focusedEntry = resolveFocus(entries, focusedId);
  const readyCount = entries.filter(e => e.phase === 'ready').length;

  return {
    entries,
    focusedEntry,
    focusedId,
    readyCount,
    statusFor,
    // handlers
    addFiles,
    startQueue,
    setEntryTitle,
    setFocus: setFocusedId,
    cancel,
    retry,
    remove,
    reset,
  };
}
