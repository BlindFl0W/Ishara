import styles from '../Upload.module.css';
import type { TranslationResponse } from '../../../types/translation.types';
import { STAGE_STEPS } from '../uploadFormats';

interface ProcessingStepperProps {
  currentStatus: TranslationResponse | null;
  onCancel: () => void;
}

/** Live stage stepper driven by WebSocket pushes, with a Cancel button. */
export function ProcessingStepper({ currentStatus, onCancel }: ProcessingStepperProps) {
  const videoTitle = currentStatus?.videoTitle || '';
  const stageIndex = currentStatus?.stage
    ? STAGE_STEPS.findIndex(s => s.key === currentStatus.stage)
    : -1;

  return (
    <div className={styles['result-loading']}>
      <h3 className={styles['stepper-title']}>{videoTitle}</h3>
      <div className={styles['stage-stepper']}>
        {STAGE_STEPS.map((step, i) => {
          const state =
            stageIndex < 0
              ? i === 0 ? 'active' : 'pending'
              : i < stageIndex ? 'done'
                : i === stageIndex ? 'active'
                  : 'pending';
          return (
            <div key={step.key} className={`${styles['stage-step']} ${styles[`stage-step--${state}`]}`}>
              <span className={styles['stage-dot']} />
              <span className={styles['stage-label']}>{step.label}</span>
            </div>
          );
        })}
      </div>
      <p>
        {currentStatus?.status === 'QUEUED' || currentStatus == null
          ? 'Waiting for an available processor…'
          : 'Processing your video, this may take a moment…'}
      </p>
      <button type="button" className={`${styles.btn} ${styles['btn--cancel']}`} onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}
