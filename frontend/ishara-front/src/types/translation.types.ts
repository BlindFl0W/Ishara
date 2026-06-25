export type TranslationStatus = 'PENDING' | 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';

/** Worker processing stages, in order, reported while PROCESSING. */
export type TranslationStage = 'EXTRACTING' | 'RECOGNIZING' | 'TRANSLATING';

/** Non-terminal statuses — the translation is still in flight. */
export const IN_PROGRESS_STATUSES: TranslationStatus[] = ['PENDING', 'QUEUED', 'PROCESSING'];

export interface InitUploadRequest {
  filename: string;
  sizeBytes: number;
  contentType: string;
  sourceLanguageCode: string;
  targetLanguageCode: string;
  videoTitle?: string;
}

export interface InitUploadResponse {
  translationId: number;
  uploadUrl: string;
  objectKey: string;
}

export interface TranslationResponse {
  translationId: number;
  status: TranslationStatus;
  translatedText: string | null;
  sourceText: string | null;
  glosses: string[] | null;
  sourceLanguageName: string;
  sourceLanguageCode: string;
  targetLanguageName: string;
  targetLanguageCode: string;
  videoTitle: string;
  createdAt: string;
  errorMessage: string | null;
  processingTimeMs: number | null;
  stage: string | null;
}

/**
 * Lifecycle of a single video in the client-side upload queue.
 *  - `ready`      dropped, not yet released by the Start button
 *  - `pending`    released by Start, waiting for an upload slot (the 3-in-flight throttle)
 *  - `uploading`  bytes are being PUT to MinIO
 *  - `committing` the /commit call is in flight
 *  - `tracking`   committed; live status comes from TranslationLiveContext.statusById[id]
 *  - `done`       reached a terminal status (COMPLETED / FAILED / CANCELLED)
 *  - `error`      a client-side failure during init/PUT/commit (no terminal row to track)
 */
export type EntryPhase =
  | 'ready'
  | 'pending'
  | 'uploading'
  | 'committing'
  | 'tracking'
  | 'done'
  | 'error';

/** One entry in the multi-file upload queue. */
export interface UploadEntry {
  /** Stable client-generated key, set before we have a server translationId. */
  localId: string;
  /** The picked file; `null` for entries restored from sessionStorage after a reload. */
  file: File | null;
  /** Display title — defaults to the filename. */
  title: string;
  /** Server id once `/init` has reserved the row; `null` while `ready`/`pending`. */
  translationId: number | null;
  phase: EntryPhase;
  /** 0–100, meaningful while `uploading`. */
  uploadProgress: number;
  /** Client-side error message (set when phase is `error`). */
  error: string | null;
  /** Languages snapshotted from the form when the entry is released by Start. */
  sourceLanguageCode: string | null;
  targetLanguageCode: string | null;
  /**
   * Server response captured from /commit or /retry, used for instant status before the WS push
   * lands. The live `statusById` push always takes priority once received.
   */
  localStatus: TranslationResponse | null;
}

export interface PageResponse<T> {
  content: T[];
  pageNumber: number;
  pageSize: number;
  totalElements: number;
  totalPages: number;
  first: boolean;
  last: boolean;
  empty: boolean;
}

export interface HistoryParams {
  page?: number;
  size?: number;
  status?: TranslationStatus;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
}