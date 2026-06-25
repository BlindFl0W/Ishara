import { Fragment, useCallback } from 'react';
import { useDropzone, type FileRejection } from 'react-dropzone';
import styles from '../Upload.module.css';
import { ACCEPTED_FORMATS, MAX_FILE_SIZE } from '../uploadFormats';

interface UploadDropzoneProps {
  validationError: string | null;
  onFilesDrop: (files: File[]) => void;
  onValidationError: (msg: string) => void;
}

/**
 * Drag-and-drop zone that accepts one or many video files. It never holds the picked files — they
 * are handed off to the queue immediately and the zone resets to its empty prompt so more can be
 * added. Rejected files are summarized rather than blocking the valid ones.
 */
export function UploadDropzone({ validationError, onFilesDrop, onValidationError }: UploadDropzoneProps) {
  const onDrop = useCallback((acceptedFiles: File[]) => {
    if (acceptedFiles.length > 0) onFilesDrop(acceptedFiles);
  }, [onFilesDrop]);

  const onDropRejected = useCallback((rejections: FileRejection[]) => {
    const tooLarge = rejections.filter(r => r.errors.some(e => e.code === 'file-too-large')).length;
    const badType = rejections.filter(r => r.errors.some(e => e.code === 'file-invalid-type')).length;
    const parts: string[] = [];
    if (tooLarge) parts.push(`${tooLarge} too large (max 500MB)`);
    if (badType) parts.push(`${badType} unsupported (use MP4, MOV, AVI or WebM)`);
    const skipped = rejections.length;
    onValidationError(
      parts.length
        ? `${skipped} file${skipped > 1 ? 's' : ''} skipped — ${parts.join(', ')}.`
        : `${skipped} file${skipped > 1 ? 's' : ''} skipped — invalid video file.`,
    );
  }, [onValidationError]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    onDropRejected,
    accept: ACCEPTED_FORMATS,
    maxSize: MAX_FILE_SIZE,
  });

  return (
    <Fragment>
      <div
        {...getRootProps()}
        className={`${styles.dropzone} ${isDragActive ? styles['drag-active'] : ''}`}
      >
        <input {...getInputProps()} id="file-input" />
        <div className={styles['dropzone-inner']}>
          <div className={styles['dropzone-icon']}>
            <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
          </div>
          <h3>Drop your videos here</h3>
          <p>or click to browse — you can add several at once</p>
          <div className={styles['actions-inline']}>
            <label
              className={`${styles.btn} ${styles['btn--primary']}`}
              htmlFor="file-input"
              onClick={e => e.stopPropagation()}
            >
              Select Video Files
            </label>
          </div>
          <p className={styles.hint}>Supports MP4, MOV, AVI, WebM (Max 500MB each)</p>
        </div>
      </div>

      {validationError && (
        <div className={styles['validation-error']}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <line x1="15" y1="9" x2="9" y2="15" />
            <line x1="9" y1="9" x2="15" y2="15" />
          </svg>
          <span>{validationError}</span>
        </div>
      )}
    </Fragment>
  );
}
