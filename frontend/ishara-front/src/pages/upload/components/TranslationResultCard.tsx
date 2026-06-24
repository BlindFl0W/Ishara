import { Fragment, useState } from 'react';
import styles from '../Upload.module.css';
import type { TranslationResponse } from '../../../types/translation.types';

interface TranslationResultCardProps {
  result: TranslationResponse;
}

/** Displays a completed translation result with Copy and Listen actions. */
export function TranslationResultCard({ result }: TranslationResultCardProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSpeak = (text: string, lang?: string | null) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    if (lang) utterance.lang = lang;
    window.speechSynthesis.speak(utterance);
  };

  return (
    <div className={styles['result-card']}>
      <div className={styles['result-header']}>
        <h3 className={styles['result-title']}>Translation Result</h3>
        <div className={styles['result-actions']}>
          <button
            type="button"
            className={styles['copy-btn']}
            onClick={() => handleSpeak(result.translatedText ?? '', result.targetLanguageCode)}
            aria-label="Listen to translation"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
              <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
            </svg>
            <span>Listen</span>
          </button>
          <button
            type="button"
            className={styles['copy-btn']}
            onClick={() => handleCopy(result.translatedText ?? '')}
            aria-label="Copy to clipboard"
          >
            {copied ? (
              <Fragment>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                <span className={styles['copied-text']}>Copied!</span>
              </Fragment>
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
              </svg>
            )}
          </button>
        </div>
      </div>

      <p className={styles['result-text']}>{result.translatedText}</p>

      {result.sourceText && result.sourceText !== result.translatedText && (
        <div className={styles['source-text-block']}>
          <h4 className={styles['source-text-title']}>Original (Arabic)</h4>
          <p className={styles['source-text']}>{result.sourceText}</p>
        </div>
      )}

      {result.glosses && result.glosses.length > 0 && (
        <div className={styles.glosses}>
          {result.glosses.map((gloss, i) => (
            <span key={i} className={styles['gloss-chip']}>{gloss}</span>
          ))}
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
