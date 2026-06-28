import { Fragment, useEffect, useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { Link, Outlet } from 'react-router-dom';
import styles from './Upload.module.css';
import FormInput from '../../components/FormInput';
import SearchableSelect from '../../components/SearchableSelect';
import { useLanguages } from '../../contexts/LanguageContext';
import { authService } from '../../services/auth.service';
import { useUploadQueue } from './hooks/useUploadQueue';
import { UploadDropzone } from './components/UploadDropzone';
import { UploadProgress } from './components/UploadProgress';
import { ProcessingStepper } from './components/ProcessingStepper';
import { TranslationResultCard } from './components/TranslationResultCard';
import { TranslationErrorCard } from './components/TranslationErrorCard';
import { UploadQueue } from './components/UploadQueue';
import type { TranslationResponse, UploadEntry } from '../../types/translation.types';

interface UploadFormData {
  signLanguage: string;
  outputLanguage: string;
  videoTitle: string;
}

export default function Upload() {
  const { signLanguages, translationLanguages, isLoading: langsLoading } = useLanguages();
  const {
    entries,
    focusedEntry,
    focusedId,
    readyCount,
    statusFor,
    addFiles,
    startQueue,
    setEntryTitle,
    setFocus,
    cancel,
    retry,
    remove,
    reset,
  } = useUploadQueue();

  const [validationError, setValidationError] = useState<string | null>(null);

  const { register, handleSubmit, reset: resetForm, control } = useForm<UploadFormData>({
    defaultValues: { signLanguage: '', outputLanguage: '', videoTitle: '' },
  });

  // Set default languages from user preferences once languages are loaded.
  useEffect(() => {
    if (signLanguages.length === 0 && translationLanguages.length === 0) return;
    authService.getCurrentUser().then(user => {
      resetForm({
        signLanguage: user.preferredSignLanguage?.code ?? signLanguages[0]?.code ?? '',
        outputLanguage: translationLanguages.find(l => l.code.toLowerCase() === user.preferredCaptionLanguage?.code?.toLowerCase())?.code ?? translationLanguages.find(l => l.code === 'en')?.code ?? '',
      });
    });
  }, [resetForm, signLanguages, translationLanguages]);

  // Auto-dismiss validation error after 5 seconds.
  useEffect(() => {
    if (!validationError) return;
    const timer = setTimeout(() => setValidationError(null), 5000);
    return () => clearTimeout(timer);
  }, [validationError]);

  const signLanguageOptions = signLanguages.map(l => ({ value: l.code, label: l.name }));
  const outputLanguageOptions = translationLanguages.map(l => ({ value: l.code, label: l.name }));

  const onStart = (data: UploadFormData) => {
    // The optional title only makes sense for a single video; multi-batch titles default to filenames.
    const readyEntries = entries.filter(e => e.phase === 'ready');
    if (readyEntries.length === 1 && data.videoTitle.trim()) {
      setEntryTitle(readyEntries[0].localId, data.videoTitle.trim());
    }
    startQueue(data.signLanguage, data.outputLanguage);
  };

  return (
    <Fragment>
      <div className={styles['header-section']}>
        <h1 className={styles['header-title']}>Video Translation</h1>
        <p className={styles.subheading}>
          Upload one or more videos (max 6 minutes / 500MB each) to translate sign language to text and speech.
        </p>
      </div>

      <section className={styles['upload-layout']}>
        <div className={styles['upload-card']}>
          <UploadDropzone
            validationError={validationError}
            onFilesDrop={(files) => addFiles(files, setValidationError)}
            onValidationError={setValidationError}
          />

          <hr className={styles.divider} />

          <form onSubmit={handleSubmit(onStart)} className={styles['form-grid']}>
            <FormInput
              id="video-title"
              label="Video Title (Optional, single video)"
              type="text"
              placeholder="Give your video a name..."
              registration={register('videoTitle')}
            />
            <Controller
              name="signLanguage"
              control={control}
              render={({ field: { value, onChange, onBlur } }) => (
                <SearchableSelect
                  id="sign-language"
                  label="Sign language"
                  options={langsLoading ? [] : signLanguageOptions}
                  value={value}
                  onChange={onChange}
                  onBlur={onBlur}
                  disabled={langsLoading}
                />
              )}
            />
            <Controller
              name="outputLanguage"
              control={control}
              render={({ field: { value, onChange, onBlur } }) => (
                <SearchableSelect
                  id="output-language"
                  label="Output Language"
                  options={langsLoading ? [] : outputLanguageOptions}
                  value={value}
                  onChange={onChange}
                  onBlur={onBlur}
                  disabled={langsLoading}
                />
              )}
            />

            <div className={styles['form-actions']}>
              <button
                type="submit"
                id="start-translation-btn"
                className={`${styles.btn} ${styles['btn--primary']} ${styles['btn--block']}`}
                disabled={readyCount === 0 || langsLoading}
              >
                {readyCount > 1 ? `Start Translation (${readyCount})` : 'Start Translation'}
              </button>

              <Link to="history" className={`${styles.btn} ${styles['btn--history']}`}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <polyline points="12 6 12 12 16 14" />
                </svg>
                View History
              </Link>
            </div>
          </form>

          <CurrentDetail
            entry={focusedEntry}
            status={focusedEntry ? statusFor(focusedEntry) : null}
            showStartOver={entries.length <= 1}
            onCancel={cancel}
            onRetry={retry}
            onReset={reset}
          />
        </div>

        {entries.length > 0 && (
          <UploadQueue
            entries={entries}
            focusedId={focusedId}
            statusFor={statusFor}
            onFocus={setFocus}
            onCancel={cancel}
            onRetry={retry}
            onRemove={remove}
          />
        )}
      </section>

      <Outlet />
    </Fragment>
  );
}

interface CurrentDetailProps {
  entry: UploadEntry | null;
  status: TranslationResponse | null;
  showStartOver: boolean;
  onCancel: (localId: string) => void;
  onRetry: (localId: string) => void;
  onReset: () => void;
}

/** The main-container detail region: the live stage/result of the focused entry. */
function CurrentDetail({ entry, status, showStartOver, onCancel, onRetry, onReset }: CurrentDetailProps) {
  if (!entry) return null;

  switch (entry.phase) {
    case 'ready':
      return <p className={styles['detail-hint']}>Ready to translate — click “Start Translation”.</p>;

    case 'pending':
      return <p className={styles['detail-hint']}>Waiting for a free slot…</p>;

    case 'uploading':
      return <UploadProgress progress={entry.uploadProgress} />;

    case 'committing':
      return <p className={styles['detail-hint']}>Finalizing upload…</p>;

    case 'tracking':
      return <ProcessingStepper currentStatus={status} onCancel={() => onCancel(entry.localId)} />;

    case 'error': {
      const isDurationError = entry.error?.includes('too long') || false;
      return (
        <div className={styles['result-error']}>
          <p>{entry.error ?? 'Upload failed. Please try again.'}</p>
          <div className={styles['detail-actions']}>
            {!isDurationError && (
              <button
                type="button"
                className={`${styles.btn} ${styles['btn--primary']}`}
                onClick={() => onRetry(entry.localId)}
              >
                Try Again
              </button>
            )}
            {showStartOver && (
              <button type="button" className={`${styles.btn} ${styles['btn--cancel']}`} onClick={onReset}>
                Start Over
              </button>
            )}
          </div>
        </div>
      );
    }

    case 'done':
      if (status?.status === 'COMPLETED') {
        return (
          <Fragment>
            <TranslationResultCard result={status} />
            {showStartOver && (
              <button type="button" className={`${styles.btn} ${styles['btn--history']}`} onClick={onReset}>
                Translate another
              </button>
            )}
          </Fragment>
        );
      }
      if (status?.status === 'FAILED') {
        const isDurationError = status.errorMessage?.includes('too long') || false;
        return (
          <Fragment>
            <TranslationErrorCard result={status} onRetry={isDurationError ? undefined : () => onRetry(entry.localId)} />
            {showStartOver && (
              <button type="button" className={`${styles.btn} ${styles['btn--history']}`} onClick={onReset}>
                Start Over
              </button>
            )}
          </Fragment>
        );
      }
      return (
        <Fragment>
          <p className={styles['detail-hint']}>Translation cancelled.</p>
          {showStartOver && (
            <button type="button" className={`${styles.btn} ${styles['btn--history']}`} onClick={onReset}>
              Start Over
            </button>
          )}
        </Fragment>
      );
  }
}
