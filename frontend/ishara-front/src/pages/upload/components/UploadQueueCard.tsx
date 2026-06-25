import styles from '../Upload.module.css';
import { bytesToSize } from '../uploadFormats';
import type { TranslationResponse, UploadEntry } from '../../../types/translation.types';

interface UploadQueueCardProps {
  entry: UploadEntry;
  status: TranslationResponse | null;
  isFocused: boolean;
  onFocus: (localId: string) => void;
  onCancel: (localId: string) => void;
  onRetry: (localId: string) => void;
  onRemove: (localId: string) => void;
}

interface Badge {
  label: string;
  className: string;
}

/** Maps an entry's phase + live status to a badge label and color class. */
function deriveBadge(entry: UploadEntry, status: TranslationResponse | null): Badge {
  switch (entry.phase) {
    case 'ready':
      return { label: 'Ready', className: 'badge--ready' };
    case 'pending':
      return { label: 'Waiting', className: 'badge--waiting' };
    case 'uploading':
      return { label: `Uploading ${entry.uploadProgress}%`, className: 'badge--uploading' };
    case 'committing':
      return { label: 'Finalizing', className: 'badge--uploading' };
    case 'tracking':
      return status?.status === 'PROCESSING'
        ? { label: 'Processing', className: 'badge--processing' }
        : { label: 'Queued', className: 'badge--queued' };
    case 'error':
      return { label: 'Failed', className: 'badge--failed' };
    case 'done':
      if (status?.status === 'COMPLETED') return { label: 'Completed', className: 'badge--completed' };
      if (status?.status === 'FAILED') return { label: 'Failed', className: 'badge--failed' };
      return { label: 'Cancelled', className: 'badge--cancelled' };
  }
}

const IN_FLIGHT_PHASES: UploadEntry['phase'][] = ['pending', 'uploading', 'committing', 'tracking'];

/** A single queue entry rendered like a History card: icon, title, meta, status badge, actions. */
export function UploadQueueCard({
  entry, status, isFocused, onFocus, onCancel, onRetry, onRemove,
}: UploadQueueCardProps) {
  const badge = deriveBadge(entry, status);
  const inFlight = IN_FLIGHT_PHASES.includes(entry.phase);
  const failed = entry.phase === 'error' || (entry.phase === 'done' && status?.status === 'FAILED');
  const removable = entry.phase === 'ready' || entry.phase === 'done' || entry.phase === 'error';

  return (
    <article
      className={`${styles['queue-card']} ${isFocused ? styles['queue-card--focused'] : ''}`}
      onClick={() => onFocus(entry.localId)}
    >
      <div className={styles['queue-card-main']}>
        <div className={styles['icon-box']}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z" />
            <polyline points="14 2 14 8 20 8" />
          </svg>
        </div>
        <div className={styles['queue-card-info']}>
          <span className={styles['queue-card-title']}>{entry.title}</span>
          <span className={styles['queue-card-meta']}>
            {entry.file ? bytesToSize(entry.file.size) : `#${entry.translationId}`}
          </span>
        </div>
        <span className={`${styles.badge} ${styles[badge.className]}`}>{badge.label}</span>
      </div>

      {entry.phase === 'uploading' && (
        <div className={styles['queue-progress']}>
          <div className={styles['queue-progress-fill']} style={{ width: `${entry.uploadProgress}%` }} />
        </div>
      )}

      {(inFlight || failed || removable) && (
        <div className={styles['queue-card-actions']}>
          {inFlight && (
            <button
              type="button"
              className={styles['queue-action']}
              onClick={e => { e.stopPropagation(); onCancel(entry.localId); }}
            >
              Cancel
            </button>
          )}
          {failed && (
            <button
              type="button"
              className={`${styles['queue-action']} ${styles['queue-action--retry']}`}
              onClick={e => { e.stopPropagation(); onRetry(entry.localId); }}
            >
              Retry
            </button>
          )}
          {removable && (
            <button
              type="button"
              className={styles['queue-action']}
              onClick={e => { e.stopPropagation(); onRemove(entry.localId); }}
            >
              Remove
            </button>
          )}
        </div>
      )}
    </article>
  );
}
