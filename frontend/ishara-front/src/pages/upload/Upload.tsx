import { Fragment, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Outlet } from 'react-router-dom';
import styles from './Upload.module.css';
import FormInput from '../../components/FormInput';
import { useLanguages } from '../../contexts/LanguageContext';
import { authService } from '../../services/auth.service';
import { useVideoUpload } from './hooks/useVideoUpload';
import { UploadDropzone } from './components/UploadDropzone';
import { UploadProgress } from './components/UploadProgress';
import { ProcessingStepper } from './components/ProcessingStepper';
import { TranslationResultCard } from './components/TranslationResultCard';
import { TranslationErrorCard } from './components/TranslationErrorCard';

interface UploadFormData {
  signLanguage: string;
  outputLanguage: string;
  videoTitle: string;
}

export default function Upload() {
  const { signLanguages, spokenLanguages, isLoading: langsLoading } = useLanguages();
  const {
    file,
    result,
    error,
    isLoading,
    uploadProgress,
    isUploading,
    isProcessing,
    currentStatus,
    validationError,
    setValidationError,
    handleFileDrop,
    handleFileRemove,
    handleSubmit: submitUpload,
    handleRetry,
    handleCancel,
  } = useVideoUpload();

  const { register, handleSubmit, reset: resetForm } = useForm<UploadFormData>({
    defaultValues: { signLanguage: '', outputLanguage: '', videoTitle: '' },
  });

  // Set default languages from user preferences once languages are loaded.
  useEffect(() => {
    if (signLanguages.length === 0 && spokenLanguages.length === 0) return;
    authService.getCurrentUser().then(user => {
      resetForm({
        signLanguage: user.preferredSignLanguage?.code ?? signLanguages[0]?.code ?? '',
        outputLanguage: user.preferredCaptionLanguage?.code ?? spokenLanguages[0]?.code ?? '',
      });
    });
  }, [resetForm, signLanguages, spokenLanguages]);

  // Auto-dismiss validation error after 5 seconds.
  useEffect(() => {
    if (!validationError) return;
    const timer = setTimeout(() => setValidationError(null), 5000);
    return () => clearTimeout(timer);
  }, [validationError]);

  const signLanguageOptions = signLanguages.map(l => ({ value: l.code, label: l.name }));
  const outputLanguageOptions = spokenLanguages.map(l => ({ value: l.code, label: l.name }));

  return (
    <Fragment>
      <div className={styles['header-section']}>
        <h1 className={styles['header-title']}>Video Translation</h1>
        <p className={styles.subheading}>
          Upload a video to translate sign language to text and speech.
        </p>
      </div>

      <section className={styles['upload-card']}>
        <UploadDropzone
          file={file}
          isLoading={isLoading}
          validationError={validationError}
          onFileDrop={handleFileDrop}
          onFileRemove={handleFileRemove}
          onValidationError={setValidationError}
        />

        {isUploading && <UploadProgress progress={uploadProgress} />}

        <hr className={styles.divider} />

        {/* Form */}
        <form onSubmit={handleSubmit(submitUpload)} className={styles['form-grid']}>
          <FormInput
            id="video-title"
            label="Video Title (Optional)"
            type="text"
            placeholder={file ? file.name : 'Give your video a name...'}
            registration={register('videoTitle')}
          />
          <FormInput
            id="sign-language"
            label="Sign language"
            type="select"
            options={langsLoading ? [] : signLanguageOptions}
            registration={register('signLanguage')}
          />
          <FormInput
            id="output-language"
            label="Output Language"
            type="select"
            options={langsLoading ? [] : outputLanguageOptions}
            registration={register('outputLanguage')}
          />

          <div className={styles['form-actions']}>
            <button
              type="submit"
              id="start-translation-btn"
              className={`${styles.btn} ${styles['btn--primary']} ${styles['btn--block']}`}
              disabled={!file || isLoading || langsLoading || isProcessing}
            >
              {isLoading || isProcessing ? 'Translating...' : 'Start Translation'}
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

        {/* Processing state — live stage stepper driven by WebSocket pushes */}
        {isProcessing && (
          <ProcessingStepper currentStatus={currentStatus} onCancel={handleCancel} />
        )}

        {/* Submit error */}
        {error && (
          <div className={styles['result-error']}>
            <p>{error}</p>
          </div>
        )}

        {/* Completed result */}
        {result?.status === 'COMPLETED' && (
          <TranslationResultCard result={result} />
        )}

        {/* Failed result */}
        {result?.status === 'FAILED' && (
          <TranslationErrorCard result={result} onRetry={handleRetry} />
        )}
      </section>

      <Outlet />
    </Fragment>
  );
}