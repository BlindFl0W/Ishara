import React, { Fragment, useCallback, useEffect, useState } from "react";
import { useDropzone, type FileRejection } from 'react-dropzone';
import { useForm } from 'react-hook-form';
import styles from "./Upload.module.css";
import FormInput from "../../components/FormInput.tsx";
import { useLanguages } from "../../contexts/LanguageContext.tsx";
import { translationService } from "../../services/translation.service.ts";
import { authService } from "../../services/auth.service.ts";
import { useTranslation } from "../../contexts/TranslationContext.tsx";
import { useTranslationPolling } from "../../hooks/useTranslationPolling.ts";
import { Link, Outlet } from "react-router-dom";

interface UploadFormData {
  signLanguage: string;
  outputLanguage: string;
  videoTitle: string;
}

const MAX_FILE_SIZE = 500 * 1024 * 1024; // 500MB
const ACCEPTED_FORMATS = { 'video/*': ['.mp4', '.mov', '.avi'] };

export default function Upload() {
  const { signLanguages, captionLanguages, isLoading: langsLoading } = useLanguages();
  const {
    file, setFile,
    result, setResult,
    error, setError,
    isLoading, setIsLoading,
    uploadProgress, setUploadProgress,
    pollingId, setPollingId,
    reset: resetTranslation,
  } = useTranslation();

  const [validationError, setValidationError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const { register, handleSubmit, reset: resetForm } = useForm<UploadFormData>({
    defaultValues: { signLanguage: '', outputLanguage: '', videoTitle: '' }
  });

  // Poll for translation status when pollingId is set
  const { translation: polledResult } = useTranslationPolling(pollingId);

  // Update result when polling returns a terminal status
  useEffect(() => {
    if (polledResult && (polledResult.status === 'COMPLETED' || polledResult.status === 'FAILED')) {
      setResult(polledResult);
      setPollingId(null);
      setIsLoading(false);
    }
  }, [polledResult, setResult, setPollingId, setIsLoading]);

  // Set default languages from user preferences once languages are loaded
  useEffect(() => {
    if (signLanguages.length === 0 && captionLanguages.length === 0) return;

    authService.getCurrentUser().then(user => {
      resetForm({
        signLanguage: user.preferredSignLanguage?.code ?? signLanguages[0]?.code ?? '',
        outputLanguage: user.preferredCaptionLanguage?.code ?? captionLanguages[0]?.code ?? '',
      });
    });
  }, [resetForm, signLanguages, captionLanguages]);

  // Auto-dismiss validation error after 5 seconds
  useEffect(() => {
    if (!validationError) return;
    const timer = setTimeout(() => setValidationError(null), 5000);
    return () => clearTimeout(timer);
  }, [validationError]);

  // --- File Handling Logic ---
  const onDrop = useCallback((acceptedFiles: File[]) => {
    const selectedFile = acceptedFiles[0];
    if (!selectedFile) return;
    setValidationError(null);
    setFile(selectedFile);
    setResult(null);
    setError(null);
    setUploadProgress(0);
    setPollingId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onDropRejected = useCallback((rejections: FileRejection[]) => {
    const rejection = rejections[0];
    if (!rejection) return;

    const error = rejection.errors[0];
    if (error?.code === 'file-too-large') {
      setValidationError('File too large. Maximum size is 500MB.');
    } else if (error?.code === 'file-invalid-type') {
      setValidationError('Unsupported file format. Please use MP4, MOV, or AVI.');
    } else {
      setValidationError('Invalid file. Please select a supported video file.');
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    onDropRejected,
    accept: ACCEPTED_FORMATS,
    maxFiles: 1,
    maxSize: MAX_FILE_SIZE,
    noClick: !!file,
  });

  const removeFile = (e: React.MouseEvent) => {
    e.stopPropagation();
    resetTranslation();
    setValidationError(null);
  };

  const bytesToSize = (bytes: number) => {
    const sizes = ["Bytes", "KB", "MB", "GB"];
    if (bytes === 0) return "0 Byte";
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return `${(bytes / Math.pow(1024, i)).toFixed(2)} ${sizes[i]}`;
  };

  // --- Copy to clipboard ---
  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for older browsers
      const textarea = document.createElement('textarea');
      textarea.value = text;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  // --- Submission Handler ---
  const onSubmit = async (data: UploadFormData) => {
    if (!file) return;
    setIsLoading(true);
    setError(null);
    setResult(null);
    setUploadProgress(0);
    setPollingId(null);

    try {
      const response = await translationService.translate(
        file,
        data.signLanguage,
        data.outputLanguage,
        data.videoTitle || file.name,
        (progressEvent) => {
          if (progressEvent.total) {
            const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
            setUploadProgress(percent);
          }
        }
      );

      // Backend returns immediately with PROCESSING status
      if (response.status === 'PROCESSING' || response.status === 'PENDING') {
        setUploadProgress(100);
        setPollingId(response.translationId);
      } else {
        // In case it completes synchronously (unlikely but safe)
        setResult(response);
        setIsLoading(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Translation failed. Please try again.");
      setIsLoading(false);
      setUploadProgress(0);
    }
  };

  // --- Language Options from context ---
  const signLanguageOptions = signLanguages.map(l => ({ value: l.code, label: l.name }));
  const outputLanguageOptions = captionLanguages.map(l => ({ value: l.code, label: l.name }));

  const isUploading = isLoading && uploadProgress < 100 && uploadProgress > 0;
  const isProcessing = isLoading && (uploadProgress >= 100 || pollingId !== null);

  return (
    <Fragment>
      <div className={styles['header-section']}>
        <h1 className={styles['header-title']}>Video Translation</h1>
        <p className={styles.subheading}>
          Upload a video to translate sign language to text and speech.
        </p>
      </div>

      <section className={styles['upload-card']}>
        {/* Dropzone */}
        <div
          {...getRootProps()}
          className={`${styles.dropzone} ${isDragActive ? styles['drag-active'] : ''} ${file ? styles['has-file'] : ''}`}
        >
          <input {...getInputProps()} id="file-input" />
          <div className={styles['dropzone-inner']}>
            {!file ? (
              <Fragment>
                <div className={styles['dropzone-icon']}>
                  <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                    <polyline points="17 8 12 3 7 8"></polyline>
                    <line x1="12" y1="3" x2="12" y2="15"></line>
                  </svg>
                </div>
                <h3>Drop your video here</h3>
                <p>or click to browse</p>
                <div className={styles['actions-inline']}>
                  {/* stopPropagation prevents double dialog */}
                  <label
                    className={`${styles.btn} ${styles['btn--primary']}`}
                    htmlFor="file-input"
                    onClick={e => e.stopPropagation()}
                  >
                    Select Video File
                  </label>
                </div>
                <p className={styles.hint}>Supports MP4, MOV, AVI (Max 500MB)</p>
              </Fragment>
            ) : (
              <div className={styles['file-chip']}>
                <div className={styles['file-info']}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"></path>
                    <polyline points="14 2 14 8 20 8"></polyline>
                  </svg>
                  <div className={styles['file-meta']}>
                    <span className={styles['file-name']}>{file.name}</span>
                    <span className={styles['file-size']}>{bytesToSize(file.size)}</span>
                  </div>
                </div>
                {!isLoading && (
                  <button type="button" className={styles['btn--remove']} onClick={removeFile} aria-label="Remove file">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18"></line>
                      <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Validation error toast */}
        {validationError && (
          <div className={styles['validation-error']}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="15" y1="9" x2="9" y2="15"></line>
              <line x1="9" y1="9" x2="15" y2="15"></line>
            </svg>
            <span>{validationError}</span>
          </div>
        )}

        {/* Upload progress bar */}
        {isUploading && (
          <div className={styles['progress-container']}>
            <div className={styles['progress-header']}>
              <span>Uploading...</span>
              <span>{uploadProgress}%</span>
            </div>
            <div className={styles['progress-bar']}>
              <div
                className={styles['progress-fill']}
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        <hr className={styles.divider} />

        {/* Form */}
        <form onSubmit={handleSubmit(onSubmit)} className={styles['form-grid']}>
          <FormInput
            id="video-title"
            label="Video Title (Optional)"
            type="text"
            placeholder={file ? file.name : "Give your video a name..."}
            registration={register("videoTitle")}
          />

          <FormInput
            id="sign-language"
            label="Sign language"
            type="select"
            options={langsLoading ? [] : signLanguageOptions}
            registration={register("signLanguage")}
          />
          <FormInput
            id="output-language"
            label="Output Language"
            type="select"
            options={langsLoading ? [] : outputLanguageOptions}
            registration={register("outputLanguage")}
          />

          <div className={styles['form-actions']}>
            <button
              type="submit"
              className={`${styles.btn} ${styles['btn--primary']} ${styles['btn--block']}`}
              disabled={!file || isLoading || langsLoading}
            >
              {isLoading ? "Translating..." : "Start Translation"}
            </button>

            <Link to="history" className={`${styles.btn} ${styles['btn--history']}`}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10"/>
                <polyline points="12 6 12 12 16 14"/>
              </svg>
              View History
            </Link>
          </div>
        </form>

        {/* Processing state (polling) */}
        {isProcessing && (
          <div className={styles['result-loading']}>
            <div className={styles['spinner']} />
            <p>Processing your video, this may take a moment...</p>
          </div>
        )}

        {/* Error state */}
        {error && (
          <div className={styles['result-error']}>
            <p>{error}</p>
          </div>
        )}

        {/* Success result */}
        {result && result.status === 'COMPLETED' && (
          <div className={styles['result-card']}>
            <div className={styles['result-header']}>
              <h3 className={styles['result-title']}>Translation Result</h3>
              <button
                type="button"
                className={styles['copy-btn']}
                onClick={() => handleCopy(result.translatedText ?? '')}
                aria-label="Copy to clipboard"
              >
                {copied ? (
                  <Fragment>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                    <span className={styles['copied-text']}>Copied!</span>
                  </Fragment>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                  </svg>
                )}
              </button>
            </div>
            <p className={styles['result-text']}>{result.translatedText}</p>
            {result.glosses && result.glosses.length > 0 && (
              <div className={styles['glosses']}>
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
        )}

        {/* Failed result */}
        {result && result.status === 'FAILED' && (
          <div className={styles['result-error']}>
            <p>{result.errorMessage ?? "Translation failed. Please try again."}</p>
          </div>
        )}

      </section>

      <Outlet />
    </Fragment>
  );
}