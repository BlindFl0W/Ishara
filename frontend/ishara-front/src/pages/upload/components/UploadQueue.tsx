import styles from '../Upload.module.css';
import { UploadQueueCard } from './UploadQueueCard';
import type { TranslationResponse, UploadEntry } from '../../../types/translation.types';

interface UploadQueueProps {
  entries: UploadEntry[];
  focusedId: string | null;
  statusFor: (entry: UploadEntry) => TranslationResponse | null;
  onFocus: (localId: string) => void;
  onCancel: (localId: string) => void;
  onRetry: (localId: string) => void;
  onRemove: (localId: string) => void;
}

/** The queue panel shown beside the upload card when more than one video is queued. */
export function UploadQueue({
  entries, focusedId, statusFor, onFocus, onCancel, onRetry, onRemove,
}: UploadQueueProps) {
  return (
    <aside className={styles['queue-panel']}>
      <div className={styles['queue-header']}>
        <h2 className={styles['queue-title']}>Queue</h2>
        <span className={styles['queue-count']}>{entries.length}</span>
      </div>
      <div className={styles['queue-list']}>
        {entries.map(entry => (
          <UploadQueueCard
            key={entry.localId}
            entry={entry}
            status={statusFor(entry)}
            isFocused={focusedId === entry.localId}
            onFocus={onFocus}
            onCancel={onCancel}
            onRetry={onRetry}
            onRemove={onRemove}
          />
        ))}
      </div>
    </aside>
  );
}
