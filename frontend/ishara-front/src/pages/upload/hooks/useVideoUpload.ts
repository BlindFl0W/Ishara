import { useCallback, useEffect, useState } from 'react';
import { translationService } from '../../../services/translation.service';
import { useTranslation } from '../../../contexts/TranslationContext';
import { useTranslationLive } from '../../../contexts/TranslationLiveContext';
import { useTranslationReconcile } from '../../../hooks/useTranslationReconcile';
import { resolveVideoContentType } from '../uploadFormats';
import type { TranslationResponse } from '../../../types/translation.types';

interface UploadFormData {
  signLanguage: string;
  outputLanguage: string;
  videoTitle: string;
}

/**
 * Owns the entire submit flow (init → uploadToPresigned → commit), upload progress / error
 * state, the live-status wiring (WebSocket-first + reconcile fallback), and the retry / cancel
 * handlers. Returns only the state and callbacks that the presentational layer needs.
 */
export function useVideoUpload() {
  const {
    file, setFile,
    result, setResult,
    error, setError,
    isLoading, setIsLoading,
    uploadProgress, setUploadProgress,
    activeTranslationId, setActiveTranslationId,
    reset: resetTranslation,
  } = useTranslation();

  const { statusById, connectionEpoch } = useTranslationLive();

  const [validationError, setValidationError] = useState<string | null>(null);

  // ── Live status resolution ───────────────────────────────────────────────
  // WS-first: read the latest pushed status; fall back to a one-shot
  // reconciliation fetch on mount/resume and whenever the socket reconnects.
  const liveStatus = activeTranslationId != null ? statusById[activeTranslationId] ?? null : null;
  const reconciledStatus = useTranslationReconcile(activeTranslationId, connectionEpoch);
  const currentStatus: TranslationResponse | null = liveStatus ?? reconciledStatus;

  // When the tracked translation reaches a terminal status, surface it and
  // stop tracking. COMPLETED/FAILED → show result card; CANCELLED → idle.
  useEffect(() => {
    if (!currentStatus) return;
    if (currentStatus.status === 'COMPLETED' || currentStatus.status === 'FAILED') {
      setResult(currentStatus);
      setActiveTranslationId(null);
      setIsLoading(false);
    } else if (currentStatus.status === 'CANCELLED') {
      setActiveTranslationId(null);
      setIsLoading(false);
    }
  }, [currentStatus, setResult, setActiveTranslationId, setIsLoading]);

  // ── File handling ────────────────────────────────────────────────────────
  const handleFileDrop = useCallback((acceptedFile: File) => {
    setFile(acceptedFile);
    setResult(null);
    setError(null);
    setUploadProgress(0);
    setActiveTranslationId(null);
    setValidationError(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleFileRemove = useCallback(() => {
    resetTranslation();
    setValidationError(null);
  }, [resetTranslation]);

  // ── Submit flow (init → PUT → commit) ───────────────────────────────────
  const handleSubmit = useCallback(async (data: UploadFormData) => {
    if (!file) return;
    setIsLoading(true);
    setError(null);
    setResult(null);
    setUploadProgress(0);
    setActiveTranslationId(null);

    try {
      const contentType = resolveVideoContentType(file);

      // 1. Reserve the translation + get a presigned upload URL.
      const init = await translationService.initUpload({
        filename: file.name,
        sizeBytes: file.size,
        contentType,
        sourceLanguageCode: data.signLanguage,
        targetLanguageCode: data.outputLanguage,
        videoTitle: data.videoTitle || file.name,
      });

      // 2. Upload the bytes directly to MinIO (bypasses the backend), tracking progress.
      //    Pass contentType so the stored object gets the correct MIME type and the
      //    backend's commit-time check accepts it (fixes AVI/MOV commit failures).
      await translationService.uploadToPresigned(init.uploadUrl, file, contentType, (evt: { loaded: number; total?: number }) => {
        if (evt.total) setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
      });
      setUploadProgress(100);

      // 3. Commit — backend verifies the object and enqueues the job (returns QUEUED).
      const committed = await translationService.commitUpload(init.translationId);
      setActiveTranslationId(committed.translationId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Translation failed. Please try again.');
      setIsLoading(false);
      setUploadProgress(0);
    }
  }, [file, setIsLoading, setError, setResult, setUploadProgress, setActiveTranslationId]);

  // ── Retry ────────────────────────────────────────────────────────────────
  const handleRetry = useCallback(async (id: number) => {
    setError(null);
    setResult(null);
    try {
      await translationService.retryTranslation(id);
      setIsLoading(true);
      setActiveTranslationId(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not retry. Please try again.');
    }
  }, [setError, setResult, setIsLoading, setActiveTranslationId]);

  // ── Cancel ───────────────────────────────────────────────────────────────
  const handleCancel = useCallback(async () => {
    if (activeTranslationId == null) return;
    const id = activeTranslationId;
    // Return to idle immediately; a late status push is ignored once there is no active id.
    resetTranslation();
    try {
      await translationService.cancelTranslation(id);
    } catch {
      // Best-effort — the translation may have already finished.
    }
  }, [activeTranslationId, resetTranslation]);

  // ── Derived state ────────────────────────────────────────────────────────
  const isUploading = isLoading && uploadProgress < 100 && uploadProgress > 0;
  // isProcessing = a translation is being tracked (covers resume-after-reload).
  const isProcessing = activeTranslationId !== null;

  return {
    // state
    file,
    result,
    error,
    isLoading,
    uploadProgress,
    isUploading,
    isProcessing,
    currentStatus,
    activeTranslationId,
    validationError,
    // handlers
    setValidationError,
    handleFileDrop,
    handleFileRemove,
    handleSubmit,
    handleRetry,
    handleCancel,
  };
}
