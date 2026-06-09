import React, { useState } from 'react';
import styles from './CreateMeetingModal.module.css';
import type { CreateInstantMeetingRequest, CreateScheduledMeetingRequest, MeetingSettings } from '../../../../types/meeting.types';

interface CreateMeetingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: unknown, type: 'instant' | 'scheduled') => Promise<void>;
}

export default function CreateMeetingModal({ isOpen, onClose, onSubmit }: CreateMeetingModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<'instant' | 'scheduled'>('instant');
  const [scheduledStartTime, setScheduledStartTime] = useState('');
  const [scheduledEndTime, setScheduledEndTime] = useState('');
  
  // Settings
  const [waitingRoomEnabled, setWaitingRoomEnabled] = useState(false);
  const [muteOnJoin, setMuteOnJoin] = useState(false);
  const [chatEnabled, setChatEnabled] = useState(true);
  const [screenShareEnabled, setScreenShareEnabled] = useState(true);

  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    
    const settings: MeetingSettings = {
        waitingRoomEnabled,
        muteOnJoin,
        chatEnabled,
        screenShareEnabled,
        maxParticipants: 10
    };

    try {
        const finalTitle = title.trim() || 'Quick Meeting';
        const finalDescription = description.trim() || null;

        if (type === 'instant') {
            const req: CreateInstantMeetingRequest = { title: finalTitle, description: finalDescription ?? undefined, settings };
            await onSubmit(req, 'instant');
        } else {
            // datetime-local gives "2026-04-14T11:38" — backend needs OffsetDateTime "2026-04-14T11:38:00+02:00"
            const toOffset = (dt: string) => {
              const d = new Date(dt);
              const off = -d.getTimezoneOffset();
              const sign = off >= 0 ? '+' : '-';
              const hh = String(Math.floor(Math.abs(off) / 60)).padStart(2, '0');
              const mm = String(Math.abs(off) % 60).padStart(2, '0');
              return `${dt}:00${sign}${hh}:${mm}`;
            };
            const req: CreateScheduledMeetingRequest = {
              title: finalTitle,
              description: finalDescription ?? undefined,
              scheduledStartTime: toOffset(scheduledStartTime),
              scheduledEndTime: toOffset(scheduledEndTime),
              settings
            };
            await onSubmit(req, 'scheduled');
        }
        onClose();
    } catch (err) {
        console.error(err);
    } finally {
        setIsSubmitting(false);
    }
  };

  return (
    <div className={styles.modalOverlay} onClick={onClose}>
      <div className={styles.modalContent} onClick={e => e.stopPropagation()}>
        <div className={styles.modalHeader}>
          <h2>Create New Meeting</h2>
          <button className={styles.closeBtn} onClick={onClose}><i className="fa-solid fa-xmark"></i></button>
        </div>

        <form onSubmit={handleSubmit} className={styles.formContainer}>
          <div className={styles.formGroup}>
            <label>Meeting Title <span style={{ color: 'var(--g-500)', fontWeight: 400, fontSize: '12px' }}>(Optional)</span></label>
            <input 
              type="text" 
              value={title} 
              onChange={e => setTitle(e.target.value)} 
              placeholder="E.g., Team Sync (defaults to 'Quick Meeting')" 
            />
          </div>

          <div className={styles.formGroup}>
            <label>Description (Optional)</label>
            <input 
              type="text" 
              value={description} 
              onChange={e => setDescription(e.target.value)} 
              placeholder="What is this meeting about?" 
            />
          </div>

          <div className={styles.formGroup}>
            <label>Meeting Type</label>
            <div className={styles.radioGroup}>
              <label className={styles.radioOption}>
                <input type="radio" name="type" checked={type === 'instant'} onChange={() => setType('instant')} />
                <i className="fa-solid fa-bolt" style={{ fontSize: '13px', color: '#fbbf24' }} />
                Start Instantly
              </label>
              <label className={styles.radioOption}>
                <input type="radio" name="type" checked={type === 'scheduled'} onChange={() => setType('scheduled')} />
                <i className="fa-solid fa-calendar-days" style={{ fontSize: '13px', color: '#a78bfa' }} />
                Schedule for Later
              </label>
            </div>
          </div>

          {type === 'scheduled' && (
            <div className={styles.timeGroup}>
              <div className={styles.formGroup}>
                <label>Start Time</label>
                <input 
                  type="datetime-local" 
                  required 
                  value={scheduledStartTime} 
                  onChange={e => setScheduledStartTime(e.target.value)} 
                />
              </div>
              <div className={styles.formGroup}>
                <label>End Time</label>
                <input 
                  type="datetime-local" 
                  required 
                  value={scheduledEndTime} 
                  onChange={e => setScheduledEndTime(e.target.value)} 
                />
              </div>
            </div>
          )}

          <div className={styles.settingsSection}>
            <h3>Meeting Settings</h3>
            <label className={styles.checkboxLabel}>
              <input type="checkbox" checked={waitingRoomEnabled} onChange={e => setWaitingRoomEnabled(e.target.checked)} />
              Enable Waiting Room
            </label>
            <label className={styles.checkboxLabel}>
              <input type="checkbox" checked={muteOnJoin} onChange={e => setMuteOnJoin(e.target.checked)} />
              Mute Participants on Join
            </label>
            <label className={styles.checkboxLabel}>
              <input type="checkbox" checked={chatEnabled} onChange={e => setChatEnabled(e.target.checked)} />
              Allow Chat
            </label>
            <label className={styles.checkboxLabel}>
              <input type="checkbox" checked={screenShareEnabled} onChange={e => setScreenShareEnabled(e.target.checked)} />
              Allow Screen Sharing
            </label>
          </div>

          <div className={styles.modalActions}>
            <button type="button" onClick={onClose} className={styles.cancelBtn}>Cancel</button>
            <button type="submit" disabled={isSubmitting} className={styles.submitBtn}>
                {isSubmitting ? 'Creating...' : (type === 'instant' ? 'Start Meeting' : 'Schedule Meeting')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
