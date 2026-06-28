import styles from '../Upload.module.css';
import type { TranslationResponse } from '../../../types/translation.types';
import { friendlyError } from '../uploadMessages';

interface TranslationErrorCardProps {
  result: TranslationResponse;
  onRetry?: (id: number) => void;
}

/** Displays a FAILED translation with a friendly message and inline retry button. */
export function TranslationErrorCard({ result, onRetry }: TranslationErrorCardProps) {
  return (
    <div className={styles['result-error']}>
      <p>{friendlyError(result.errorMessage)}</p>
      {onRetry && (
        <button
          type="button"
          className={`${styles.btn} ${styles['btn--primary']}`}
          onClick={() => onRetry(result.translationId)}
        >
          Try Again
        </button>
      )}
    </div>
  );
}
