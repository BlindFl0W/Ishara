import type { TranslationStage } from '../../types/translation.types';

export const EXT_CONTENT_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
};

export const ALLOWED_CONTENT_TYPES = new Set(Object.values(EXT_CONTENT_TYPES));

/** Accepted format map for react-dropzone's `accept` prop. */
export const ACCEPTED_FORMATS = { 'video/*': ['.mp4', '.mov', '.avi', '.webm'] };

export const MAX_FILE_SIZE = 500 * 1024 * 1024; // 500 MB

/**
 * Resolves the canonical MIME type for a video file.
 * Prefers the browser-supplied `File.type` when it is in the allow-list,
 * otherwise falls back to the extension-based mapping.
 */
export function resolveVideoContentType(file: File): string {
  if (file.type && ALLOWED_CONTENT_TYPES.has(file.type)) return file.type;
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : '';
  return EXT_CONTENT_TYPES[ext] ?? 'video/mp4';
}

/** Human-readable file size, e.g. 12.34 MB. */
export function bytesToSize(bytes: number): string {
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  if (bytes === 0) return '0 Byte';
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(2)} ${sizes[i]}`;
}

/** Ordered worker stages for the processing stepper. */
export const STAGE_STEPS: { key: TranslationStage; label: string }[] = [
  { key: 'EXTRACTING', label: 'Reading video' },
  { key: 'RECOGNIZING', label: 'Recognizing signs' },
  { key: 'TRANSLATING', label: 'Translating' },
];
