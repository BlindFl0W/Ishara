import { Fragment, useCallback } from 'react';
import { useDropzone, type FileRejection } from 'react-dropzone';
import styles from '../Upload.module.css';
import { ACCEPTED_FORMATS, MAX_FILE_SIZE } from '../uploadFormats';

interface UploadDropzoneProps {
  file: File | null;
  isLoading: boolean;
  validationError: string | null;
  onFileDrop: (file: File) => void;
  onFileRemove: () => void;
  onValidationError: (msg: string) => void;
}

function bytesToSize(bytes: number): string {
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  if (bytes === 0) return '0 Byte';
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(2)} ${sizes[i]}`;
}

/** Drag-and-drop zone with file chip display and validation error toast. */
export function UploadDropzone({
  file,
  isLoading,
  validationError,
  onFileDrop,
  onFileRemove,
  onValidationError,
}: UploadDropzoneProps) {
  const onDrop = useCallback((acceptedFiles: File[]) => {
    const selected = acceptedFiles[0];
    if (selected) onFileDrop(selected);
  }, [onFileDrop]);

  const onDropRejected = useCallback((rejections: FileRejection[]) => {
    const err = rejections[0]?.errors[0];
    if (err?.code === 'file-too-large') {
      onValidationError('File too large. Maximum size is 500MB.');
    } else if (err?.code === 'file-invalid-type') {
      onValidationError('Unsupported file format. Please use MP4, MOV, AVI or WebM.');
    } else {
      onValidationError('Invalid file. Please select a supported video file.');
    }
  }, [onValidationError]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    onDropRejected,
    accept: ACCEPTED_FORMATS,
    maxFiles: 1,
    maxSize: MAX_FILE_SIZE,
    noClick: !!file,
  });

  return (
    <>
      <div
        {...getRootProps()}
        className={`${styles.dropzone} ${isDragActive ? styles['drag-active'] : ''} ${file ? styles['has-file'] : ''}`}
      >
        <input {...getInputProps()} id="file-input" />
        <div className={styles['dropzone-inner']}>
          {!file ? (
            <Fragment>
              <div className={styles['dropzone-icon']}>
                <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
              </div>
              <h3>Drop your video here</h3>
              <p>or click to browse</p>
              <div className={styles['actions-inline']}>
                <label
                  className={`${styles.btn} ${styles['btn--primary']}`}
                  htmlFor="file-input"
                  onClick={e => e.stopPropagation()}
                >
                  Select Video File
                </label>
              </div>
              <p className={styles.hint}>Supports MP4, MOV, AVI, WebM (Max 500MB)</p>
            </Fragment>
          ) : (
            <div className={styles['file-chip']}>
              <div className={styles['file-info']}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
                  <polyline points="14 2 14 8 20 8" />
                </svg>
                <div className={styles['file-meta']}>
                  <span className={styles['file-name']}>{file.name}</span>
                  <span className={styles['file-size']}>{bytesToSize(file.size)}</span>
                </div>
              </div>
              {!isLoading && (
                <button
                  type="button"
                  className={styles['btn--remove']}
                  onClick={e => { e.stopPropagation(); onFileRemove(); }}
                  aria-label="Remove file"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              )}
            </div>
          )}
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
    </>
  );
}
