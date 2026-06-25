import type { TranslationNotification } from '../contexts/TranslationLiveContext.tsx';
import styles from '../components/TranslationToast.module.css';

interface Props {
  notifications: TranslationNotification[];
  onDismiss: (id: number) => void;
}

export default function TranslationToast({ notifications, onDismiss }: Props) {
  if (notifications.length === 0) return null;

  return (
    <div className={styles.container}>
      {notifications.map(n => {
        const isSuccess = n.translation.status === 'COMPLETED';
        const isFailed = n.translation.status === 'FAILED';

        return (
          <div
            key={n.id}
            className={`${styles.toast} ${isSuccess ? styles['toast--success'] : ''} ${isFailed ? styles['toast--error'] : ''}`}
          >
            <div className={styles.icon}>
              {isSuccess ? (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                  <polyline points="22 4 12 14.01 9 11.01" />
                </svg>
              ) : (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="15" y1="9" x2="9" y2="15" />
                  <line x1="9" y1="9" x2="15" y2="15" />
                </svg>
              )}
            </div>
            <div className={styles.content}>
              <span className={styles.title}>
                {isSuccess ? 'Translation Complete' : 'Translation Failed'}
              </span>
              <span className={styles.subtitle}>
                {n.translation.videoTitle}
              </span>
            </div>
            <button
              className={styles.close}
              onClick={() => onDismiss(n.id)}
              aria-label="Dismiss notification"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>
        );
      })}
    </div>
  );
}
