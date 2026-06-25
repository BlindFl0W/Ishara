import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { translationService } from "../../services/translation.service";
import type { TranslationResponse, TranslationStatus, HistoryParams, PageResponse } from "../../types/translation.types";
import styles from "./History.module.css";
import { useNavigate } from "react-router-dom";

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

const STATUS_FILTERS: { label: string; value: TranslationStatus | '' }[] = [
  { label: 'All', value: '' },
  { label: 'Completed', value: 'COMPLETED' },
  { label: 'Processing', value: 'PROCESSING' },
  { label: 'Failed', value: 'FAILED' },
];

const PAGE_SIZE = 10;

export default function History() {
  const [pageData, setPageData] = useState<PageResponse<TranslationResponse> | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  // Filters and sorting
  const [statusFilter, setStatusFilter] = useState<TranslationStatus | ''>('');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [currentPage, setCurrentPage] = useState(0);

  // Action states
  const [retryingIds, setRetryingIds] = useState<Set<number>>(new Set());
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  // Polling for retried translations
  const [pollingIds, setPollingIds] = useState<Set<number>>(new Set());
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const navigate = useNavigate();

  const fetchHistory = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const params: HistoryParams = {
        page: currentPage,
        size: PAGE_SIZE,
        sortBy: 'createdAt',
        sortDir,
      };
      if (statusFilter) params.status = statusFilter;

      const data = await translationService.getHistory(params);
      setPageData(data);
    } catch {
      setError("Failed to load translation history.");
    } finally {
      setIsLoading(false);
    }
  }, [currentPage, statusFilter, sortDir]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  // Poll retried translations every 3 seconds until they finish
  useEffect(() => {
    if (pollingIds.size === 0) {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
      return;
    }

    const poll = async () => {
      const finishedIds: number[] = [];

      for (const id of pollingIds) {
        try {
          const result = await translationService.getTranslation(id);
          if (result.status === 'COMPLETED' || result.status === 'FAILED') {
            finishedIds.push(id);
            // Update the card in the list
            setPageData(prev => {
              if (!prev) return prev;
              return {
                ...prev,
                content: prev.content.map(t => t.translationId === id ? result : t),
              };
            });
          }
        } catch {
          // Silently ignore polling errors
        }
      }

      if (finishedIds.length > 0) {
        setPollingIds(prev => {
          const next = new Set(prev);
          finishedIds.forEach(id => next.delete(id));
          return next;
        });
      }
    };

    pollingRef.current = setInterval(poll, 3000);

    return () => {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    };
  }, [pollingIds]);

  const toggleExpand = (id: number) => {
    setExpandedId(prev => prev === id ? null : id);
  };

  // --- Actions ---
  const handleRetry = async (id: number) => {
    setRetryingIds(prev => new Set(prev).add(id));
    try {
      const updated = await translationService.retryTranslation(id);
      setPageData(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          content: prev.content.map(t => t.translationId === id ? updated : t),
        };
      });
      // Start polling for this translation
      setPollingIds(prev => new Set(prev).add(id));
    } catch {
      setError("Failed to retry translation.");
    } finally {
      setRetryingIds(prev => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleDelete = async (id: number) => {
    setDeletingId(id);
    try {
      await translationService.deleteTranslation(id);
      setDeleteConfirmId(null);
      // Remove from local state
      setPageData(prev => {
        if (!prev) return prev;
        const newContent = prev.content.filter(t => t.translationId !== id);
        return {
          ...prev,
          content: newContent,
          totalElements: prev.totalElements - 1,
          empty: newContent.length === 0,
        };
      });
    } catch {
      setError("Failed to delete translation.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleCopy = async (text: string, id: number) => {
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
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // --- Filter/Sort handlers ---
  const handleStatusFilter = (value: TranslationStatus | '') => {
    setStatusFilter(value);
    setCurrentPage(0);
  };

  const handleSortChange = (value: string) => {
    setSortDir(value as 'desc' | 'asc');
    setCurrentPage(0);
  };

  const translations = pageData?.content ?? [];

  if (isLoading && !pageData) {
    return <div className={styles.loading}><div className={styles.spinner} /></div>;
  }

  if (error && !pageData) {
    return <div className={styles.error}>{error}</div>;
  }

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

      {/* Toolbar: Filters + Sort */}
      <div className={styles.toolbar}>
        <div className={styles['filter-group']}>
          {STATUS_FILTERS.map(f => (
            <button
              key={f.value}
              className={`${styles['filter-chip']} ${statusFilter === f.value ? styles['filter-chip--active'] : ''}`}
              onClick={() => handleStatusFilter(f.value)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <select
          className={styles['sort-select']}
          value={sortDir}
          onChange={e => handleSortChange(e.target.value)}
        >
          <option value="desc">Newest first</option>
          <option value="asc">Oldest first</option>
        </select>
      </div>

      {/* Inline error for action failures */}
      {error && pageData && (
        <div className={styles['action-error']}>
          <span>{error}</span>
          <button onClick={() => setError(null)} className={styles['dismiss-btn']}>✕</button>
        </div>
      )}

      {translations.length === 0 ? (
        <div className={styles.empty}>
          <p>No translations found{statusFilter ? ` with status "${statusFilter}"` : ''}.</p>
        </div>
      ) : (
        <Fragment>
          <div className={styles.list}>
            {translations.map(t => {
              const isExpanded = expandedId === t.translationId;
              const isRetrying = retryingIds.has(t.translationId);
              const isDeleting = deletingId === t.translationId;
              const isCopied = copiedId === t.translationId;

              return (
                <article
                  key={t.translationId}
                  className={`${styles.card} ${isExpanded ? styles['card--expanded'] : ''} ${isDeleting ? styles['card--deleting'] : ''}`}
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
                          <div className={styles['body-header']}>
                            <button
                              className={styles['copy-btn']}
                              onClick={() => handleCopy(t.translatedText ?? '', t.translationId)}
                            >
                              {isCopied ? (
                                <>
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="20 6 9 17 4 12"></polyline>
                                  </svg>
                                  Copied!
                                </>
                              ) : (
                                <>
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                                  </svg>
                                  Copy
                                </>
                              )}
                            </button>
                          </div>
                          <p className={styles['result-text']}>{t.translatedText}</p>
                          {t.glosses && t.glosses.length > 0 && (
                            <div className={styles.glosses}>
                              {t.glosses.map((g, i) => (
                                <span key={i} className={styles['gloss-chip']}>{g}</span>
                              ))}
                            </div>
                          )}
                          {t.processingTimeMs != null && (
                            <p className={styles['processing-time']}>
                              ⏱ Processed in {(t.processingTimeMs / 1000).toFixed(1)}s
                            </p>
                          )}
                        </>
                      )}

                      {t.status === 'FAILED' && (
                        <>
                          <p className={styles['error-text']}>
                            {t.errorMessage ?? "Translation failed."}
                          </p>
                          <button
                            className={styles['retry-btn']}
                            onClick={() => handleRetry(t.translationId)}
                            disabled={isRetrying}
                          >
                            {isRetrying ? (
                              <>
                                <div className={styles['btn-spinner']} />
                                Retrying...
                              </>
                            ) : (
                              <>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="23 4 23 10 17 10"></polyline>
                                  <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
                                </svg>
                                Retry Translation
                              </>
                            )}
                          </button>
                        </>
                      )}

                      {t.status === 'PROCESSING' && (
                        <div className={styles['processing-row']}>
                          <div className={styles['btn-spinner']} />
                          <p className={styles['meta-text']}>Still processing...</p>
                        </div>
                      )}

                      {/* Delete button */}
                      <div className={styles['card-actions']}>
                        <button
                          className={styles['delete-btn']}
                          onClick={() => setDeleteConfirmId(t.translationId)}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="3 6 5 6 21 6"></polyline>
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                          </svg>
                          Delete
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {/* Pagination */}
          {pageData && pageData.totalPages > 1 && (
            <div className={styles.pagination}>
              <span className={styles['page-info']}>
                Showing {currentPage * PAGE_SIZE + 1}–{Math.min((currentPage + 1) * PAGE_SIZE, pageData.totalElements)} of {pageData.totalElements}
              </span>
              <div className={styles['page-controls']}>
                <button
                  className={styles['page-btn']}
                  disabled={pageData.first}
                  onClick={() => setCurrentPage(p => p - 1)}
                >
                  Previous
                </button>
                {Array.from({ length: pageData.totalPages }, (_, i) => (
                  <button
                    key={i}
                    className={`${styles['page-btn']} ${i === currentPage ? styles['page-btn--active'] : ''}`}
                    onClick={() => setCurrentPage(i)}
                  >
                    {i + 1}
                  </button>
                ))}
                <button
                  className={styles['page-btn']}
                  disabled={pageData.last}
                  onClick={() => setCurrentPage(p => p + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </Fragment>
      )}

      {/* Delete confirmation modal */}
      {deleteConfirmId !== null && (
        <div className={styles['modal-overlay']} onClick={() => setDeleteConfirmId(null)}>
          <div className={styles['confirm-modal']} onClick={e => e.stopPropagation()}>
            <h3>Delete Translation</h3>
            <p>Are you sure you want to delete this translation? This action cannot be undone.</p>
            <div className={styles['modal-actions']}>
              <button
                className={styles['modal-cancel']}
                onClick={() => setDeleteConfirmId(null)}
              >
                Cancel
              </button>
              <button
                className={styles['modal-delete']}
                onClick={() => handleDelete(deleteConfirmId)}
                disabled={deletingId === deleteConfirmId}
              >
                {deletingId === deleteConfirmId ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Fragment>
  );
}