import { Fragment, useEffect, useState } from "react";
import { translationService } from "../../services/translation.service";
import type { TranslationResponse } from "../../types/translation.types";
import styles from "./History.module.css";
import {useNavigate} from "react-router-dom";

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString('en-US', {
    year: 'numeric', month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
}

function getPreview(text: string | null) {
  if (!text) return null;
  return text.length > 80 ? text.slice(0, 80) + '...' : text;
}

export default function History() {
  const [translations, setTranslations] = useState<TranslationResponse[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const navigate = useNavigate();

  useEffect(() => {
    translationService.getHistory()
      .then(setTranslations)
      .catch(() => setError("Failed to load translation history."))
      .finally(() => setIsLoading(false));
  }, []);

  const toggleExpand = (id: number) => {
    setExpandedId(prev => prev === id ? null : id);
  };

  if (isLoading) return <div className={styles.loading}><div className={styles.spinner} /></div>;
  if (error) return <div className={styles.error}>{error}</div>;

  return (
    <Fragment>
      <div className={styles['header-section']}>
        <button className={styles['back-btn']} onClick={() => navigate(-1)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="19" y1="12" x2="5" y2="12"/>
            <polyline points="12 19 5 12 12 5"/>
          </svg>
          Back
        </button>
        <h1 className={styles['header-title']}>Translation History</h1>
        <p className={styles.subheading}>Your past video translations.</p>
      </div>

      {translations.length === 0 ? (
        <div className={styles.empty}>
          <p>No translations yet. Upload a video to get started.</p>
        </div>
      ) : (
        <div className={styles.list}>
          {translations.map(t => {
            const isExpanded = expandedId === t.translationId;
            return (
              <article
                key={t.translationId}
                className={`${styles.card} ${isExpanded ? styles['card--expanded'] : ''}`}
              >
                {/* Card Header — always visible, click to expand */}
                <div className={styles['card-header']} onClick={() => toggleExpand(t.translationId)}>
                  <div className={styles['card-left']}>
                    <div className={styles['icon-box']}>
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/>
                        <polyline points="14 2 14 8 20 8"/>
                      </svg>
                    </div>
                    <div className={styles['card-info']}>
                      <span className={styles['card-title']}>{t.videoTitle}</span>
                      <span className={styles['card-meta']}>
                        {t.sourceLanguageName} → {t.targetLanguageName} · {formatDate(t.createdAt)}
                      </span>
                      {!isExpanded && t.status === 'COMPLETED' && (
                        <span className={styles['card-preview']}>{getPreview(t.translatedText)}</span>
                      )}
                    </div>
                  </div>
                  <div className={styles['card-right']}>
                    <span className={`${styles.badge} ${styles[`badge--${t.status.toLowerCase()}`]}`}>
                      {t.status}
                    </span>
                    <svg
                      className={`${styles.chevron} ${isExpanded ? styles['chevron--open'] : ''}`}
                      width="18" height="18" viewBox="0 0 24 24" fill="none"
                      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                    >
                      <polyline points="6 9 12 15 18 9"/>
                    </svg>
                  </div>
                </div>

                {/* Expanded content */}
                {isExpanded && (
                  <div className={styles['card-body']}>
                    <hr className={styles.divider} />
                    {t.status === 'COMPLETED' && (
                      <>
                        <p className={styles['result-text']}>{t.translatedText}</p>
                        {t.glosses && t.glosses.length > 0 && (
                          <div className={styles.glosses}>
                            {t.glosses.map((g, i) => (
                              <span key={i} className={styles['gloss-chip']}>{g}</span>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                    {t.status === 'FAILED' && (
                      <p className={styles['error-text']}>
                        {t.errorMessage ?? "Translation failed."}
                      </p>
                    )}
                    {t.status === 'PROCESSING' && (
                      <p className={styles['meta-text']}>Still processing...</p>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </Fragment>
  );
}