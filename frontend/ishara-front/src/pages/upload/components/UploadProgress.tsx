import styles from '../Upload.module.css';

interface UploadProgressProps {
  progress: number;
}

/** Progress bar shown while bytes are being PUT to MinIO. */
export function UploadProgress({ progress }: UploadProgressProps) {
  return (
    <div className={styles['progress-container']}>
      <div className={styles['progress-header']}>
        <span>Uploading...</span>
        <span>{progress}%</span>
      </div>
      <div className={styles['progress-bar']}>
        <div
          className={styles['progress-fill']}
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  );
}
