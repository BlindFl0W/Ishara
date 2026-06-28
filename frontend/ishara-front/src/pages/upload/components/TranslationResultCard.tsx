import styles from '../Upload.module.css';
import type { TranslationResponse } from '../../../types/translation.types';
import { TranslationActions } from '../../../components/TranslationActions';

interface TranslationResultCardProps {
  result: TranslationResponse;
}

/** Displays a completed translation result with Copy and Listen actions. */
export function TranslationResultCard({ result }: TranslationResultCardProps) {

  return (
    <div className={styles['result-card']}>
      {/* Translation Result Card */}
      <div className={styles['inner-card']}>
        <div className={styles['result-header']}>
          <h3 className={styles['result-title']}>
            Translation Result <span className={styles['lang-badge']}>{result.targetLanguageName || 'Target'}</span>
          </h3>
          <div className={styles['result-actions']}>
            <TranslationActions text={result.translatedText ?? ''} languageCode={result.targetLanguageCode} />
          </div>
        </div>
        <p className={styles['result-text']}>{result.translatedText}</p>
      </div>

      {/* Original Text Card */}
      {result.sourceText && result.sourceText !== result.translatedText && (
        <div className={styles['inner-card']}>
          <div className={styles['result-header']}>
            <h3 className={styles['result-title']}>
              Original <span className={styles['lang-badge']}>{result.sourceLanguageName || 'Source'}</span>
            </h3>
            <div className={styles['result-actions']}>
              <TranslationActions text={result.sourceText} languageCode={result.sourceLanguageCode ?? 'ar'} />
            </div>
          </div>
          <p className={styles['result-text']}>{result.sourceText}</p>
        </div>
      )}

      {/* Glosses Card */}
      {result.glosses && result.glosses.length > 0 && (
        <div className={styles['inner-card']}>
          <div className={styles['result-header']}>
            <h3 className={styles['result-title']}>Extracted Glosses</h3>
          </div>
          <div className={styles.glosses}>
            {result.glosses.map((gloss, i) => (
              <span key={i} className={styles['gloss-chip']}>{gloss}</span>
            ))}
          </div>
        </div>
      )}

      {result.processingTimeMs != null && (
        <p className={styles['processing-time']}>
          ⏱ Processed in {(result.processingTimeMs / 1000).toFixed(1)}s
        </p>
      )}
    </div>
  );
}
