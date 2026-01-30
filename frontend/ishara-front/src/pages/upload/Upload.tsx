import React, {Fragment, useCallback, useState} from "react";
import { useDropzone } from 'react-dropzone';
import { useForm } from 'react-hook-form';
import styles from "./Upload.module.css";
import FormInput from "../../components/FormInput.tsx";
import {useAuthCheck} from "../../components/useAuthCheck.tsx";

interface UploadFormData {
  signLanguage: string;
  outputLanguage: string;
}

export default function Upload() {
  useAuthCheck();

  const [file, setFile] = useState<File | null>(null);

  // Setup React Hook Form
  const { register, handleSubmit } = useForm<UploadFormData>({
    defaultValues: {
      signLanguage: 'ASL (American Sign Language)',
      outputLanguage: 'English'
    }
  });

  // --- File Handling Logic ---
  const onDrop = useCallback((acceptedFiles: File[]) => {
    const selectedFile = acceptedFiles[0];
    if (selectedFile) {
      if (selectedFile.size > 500 * 1024 * 1024) {
        alert("Please select a file under 500MB.");
        return;
      }
      setFile(selectedFile);
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'video/*': ['.mp4', '.mov', '.avi']
    },
    maxFiles: 1,
    noClick: !!file
  });

  const removeFile = (e: React.MouseEvent) => {
    e.stopPropagation();
    setFile(null);
  };

  const bytesToSize = (bytes: number) => {
    const sizes = ["Bytes", "KB", "MB", "GB"];
    if (bytes === 0) return "0 Byte";
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return `${(bytes / Math.pow(1024, i)).toFixed(2)} ${sizes[i]}`;
  };

  // --- Submission Handler ---
  const onSubmit = (data: UploadFormData) => {
    if (!file) return;
    console.log("Submitting:", { file, ...data });
    alert("Starting translation...");
    // Add your API call here
  };

  // --- Select Options ---
  const signLanguageOptions = [
    { value: 'ASL (American Sign Language)', label: 'ASL (American Sign Language)' },
    { value: 'ArSL (Arabic Sign Language)', label: 'ArSL (Arabic Sign Language)' },
    { value: 'SSL (Saudi Sign Language)', label: 'SSL (Saudi Sign Language)' },
    { value: 'BSL (British Sign Language)', label: 'BSL (British Sign Language)' },
  ];

  const outputLanguageOptions = [
    { value: 'English', label: 'English' },
    { value: 'Arabic', label: 'Arabic' },
    { value: 'French', label: 'French' },
    { value: 'Spanish', label: 'Spanish' },
  ];

  return (
    <Fragment>
      <div className={styles['header-section']}>
        <h1 className={styles['header-title']}>Video Translation</h1>
        <p className={styles.subheading}>
          Upload a video to translate sign language to text and speech.
        </p>
      </div>

      <section className={styles['upload-card']}>
        <div
          {...getRootProps()}
          className={`${styles.dropzone} ${isDragActive ? styles['drag-active'] : ''} ${file ? styles['has-file'] : ''}`}
        >
          <input {...getInputProps()} id="file-input" />

          <div className={styles['dropzone-inner']}>
            {!file ? (
              <Fragment>
                <div className={styles['dropzone-icon']}>
                  <svg
                    width="48"
                    height="48"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                    <polyline points="17 8 12 3 7 8"></polyline>
                    <line x1="12" y1="3" x2="12" y2="15"></line>
                  </svg>
                </div>
                <h3>Drop your video here</h3>
                <p>or click to browse</p>

                <div className={styles['actions-inline']}>
                  <label
                    className={`${styles.btn} ${styles['btn--primary']}`}
                    htmlFor="file-input"
                  >
                    Select Video File
                  </label>
                </div>
                <p className={styles.hint}>Supports MP4, MOV, AVI (Max 500MB)</p>
              </Fragment>
            ) : (
              <div className={styles['file-chip']}>
                <div className={styles['file-info']}>
                  <svg
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <path
                      d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"
                    ></path>
                    <polyline points="14 2 14 8 20 8"></polyline>
                  </svg>
                  <div className={styles['file-meta']}>
                    <span className={styles['file-name']}>{file.name}</span>
                    <span className={styles['file-size']}>{bytesToSize(file.size)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  className={styles['btn--remove']}
                  onClick={removeFile}
                  aria-label="Remove file"
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                  </svg>
                </button>
              </div>
            )}
          </div>
        </div>

        <hr className={styles.divider}/>

        <form onSubmit={handleSubmit(onSubmit)} className={styles['form-grid']}>
          <FormInput
            id="sign-language"
            label="Sign language"
            type="select"
            options={signLanguageOptions}
            registration={register("signLanguage")}
          />

          <FormInput
            id="output-language"
            label="Output Language"
            type="select"
            options={outputLanguageOptions}
            registration={register("outputLanguage")}
          />

          <button
            type="button"
            className={`${styles.btn} ${styles['btn--primary']} ${styles['btn--block']}`}
            disabled={!file}
          >
            Start Translation
          </button>
        </form>
      </section>
    </Fragment>
  )
}