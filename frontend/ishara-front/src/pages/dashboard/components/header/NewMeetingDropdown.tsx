import React, { useState, useRef, useEffect } from 'react';
import styles from './NewMeetingDropdown.module.css';
import { meetingService } from '../../../../services/meeting.service.ts';
import ScheduleMeetingModal from './ScheduleMeetingModal';

interface NewMeetingDropdownProps {
  onMeetingCreated?: () => void;
  onJoinInstant: (meetingCode: string, token: string, url: string) => void;
  triggerButtonClassName: string;
}

export default function NewMeetingDropdown({ onMeetingCreated, onJoinInstant, triggerButtonClassName }: NewMeetingDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isLaterModalOpen, setIsLaterModalOpen] = useState(false);
  const [isScheduleOpen, setIsScheduleOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdMeetingCode, setCreatedMeetingCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleInstantMeeting = async () => {
    setIsOpen(false);
    try {
      // Create instantly without asking for title (backend defaults to "Quick Meeting")
      const res = await meetingService.createInstantMeeting({});
      onJoinInstant(res.meetingCode, res.livekitToken, res.livekitUrl);
    } catch (err) {
      console.error('Failed to create instant meeting', err);
    }
  };

  const handleLaterMeetingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await meetingService.createLaterMeeting({
        title: title.trim() || undefined,
        description: description.trim() || undefined,
      });
      setCreatedMeetingCode(res.meetingCode);
      onMeetingCreated?.();
    } catch (err: any) {
      console.error('Failed to create later meeting', err);
      setErrorMessage(err.response?.data?.message || err.message || 'Failed to create meeting. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const openLaterModal = () => {
    setIsOpen(false);
    setIsLaterModalOpen(true);
    setCreatedMeetingCode(null);
    setTitle('');
    setDescription('');
    setCopied(false);
    setErrorMessage(null);
  };

  const copyToClipboard = () => {
    if (createdMeetingCode) {
      const link = `${window.location.origin}/meeting/${createdMeetingCode}`;
      navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className={styles.dropdownContainer} ref={dropdownRef}>
      <button 
        className={triggerButtonClassName}
        onClick={() => setIsOpen(!isOpen)}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }} 
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <path d="M16 12.75H8C7.59 12.75 7.25 12.41 7.25 12C7.25 11.59 7.59 11.25 8 11.25H16C16.41 11.25 16.75 11.59 16.75 12C16.75 12.41 16.41 12.75 16 12.75Z" fill="#FAFBFC" />
          <path d="M12 16.75C11.59 16.75 11.25 16.41 11.25 16V8C11.25 7.59 11.59 7.25 12 7.25C12.41 7.25 12.75 7.59 12.75 8V16C12.75 16.41 12.41 16.75 12 16.75Z" fill="#FAFBFC" />
        </svg>
        <span>New Meeting</span>
      </button>

      {isOpen && (
        <div className={styles.dropdownMenu}>
          <button className={styles.dropdownItem} onClick={openLaterModal}>
            <div className={styles.iconWrapper}>
              <i className="fa-solid fa-link" style={{ color: '#4f46e5' }}></i>
            </div>
            Create a meeting for later
          </button>
          
          <button className={styles.dropdownItem} onClick={handleInstantMeeting}>
            <div className={styles.iconWrapper}>
              <i className="fa-solid fa-plus" style={{ color: '#fbbf24' }}></i>
            </div>
            Start an instant meeting
          </button>
          
          <button
            className={styles.dropdownItem}
            onClick={() => { setIsOpen(false); setIsScheduleOpen(true); }}
          >
            <div className={styles.iconWrapper}>
              <i className="fa-solid fa-calendar-days" style={{ color: '#a78bfa' }}></i>
            </div>
            Schedule a meeting
          </button>
        </div>
      )}

      {/* Modal for "Create for later" */}
      {isLaterModalOpen && (
        <div className={styles.modalOverlay} onClick={() => setIsLaterModalOpen(false)}>
          <div className={styles.modalContent} onClick={e => e.stopPropagation()}>
              <div className={styles.modalHeader}>
                <h2>{createdMeetingCode ? 'Meeting Created!' : 'Create Meeting for Later'}</h2>
                <button className={styles.closeBtn} onClick={() => setIsLaterModalOpen(false)}>
                  <i className="fa-solid fa-xmark"></i>
                </button>
              </div>

              {createdMeetingCode ? (
                <div className={styles.successView}>
                  <p style={{ marginBottom: '1rem', color: 'var(--text-secondary)' }}>Share this link with others so they can join when you start the meeting.</p>
                  <div className={styles.linkCard}>
                    <code style={{ background: 'var(--g-900)', padding: '0.5rem', borderRadius: '4px', display: 'block', marginBottom: '0.5rem', wordBreak: 'break-all' }}>
                      {window.location.origin}/meeting/{createdMeetingCode}
                    </code>
                    <button type="button" onClick={copyToClipboard} className={styles.submitBtn} style={{ width: '100%', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem' }}>
                      <i className={`fa-solid ${copied ? 'fa-check' : 'fa-copy'}`}></i>
                      {copied ? 'Copied!' : 'Copy Link'}
                    </button>
                  </div>
                  <div className={styles.modalActions}>
                    <button type="button" onClick={() => setIsLaterModalOpen(false)} className={styles.cancelBtn}>
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleLaterMeetingSubmit}>
                  {errorMessage && (
                    <div style={{ color: '#ef4444', fontSize: '0.875rem', marginBottom: '1rem', padding: '0.5rem', background: 'rgba(239, 68, 68, 0.1)', borderRadius: '0.25rem', border: '1px solid rgba(239, 68, 68, 0.2)' }}>
                      {errorMessage}
                    </div>
                  )}
                  <div className={styles.formGroup}>
                    <label>Meeting Title <span style={{ color: 'var(--text-muted)', fontWeight: 400, fontSize: '12px' }}>(Optional)</span></label>
                    <input 
                      type="text" 
                      value={title} 
                      onChange={e => setTitle(e.target.value)} 
                      placeholder="e.g. Team Standup"
                      autoFocus
                    />
                  </div>
                  <div className={styles.formGroup}>
                    <label>Description <span style={{ color: 'var(--text-muted)', fontWeight: 400, fontSize: '12px' }}>(Optional)</span></label>
                    <input 
                      type="text" 
                      value={description} 
                      onChange={e => setDescription(e.target.value)} 
                      placeholder="What is this meeting about?"
                    />
                  </div>
                  <div className={styles.modalActions}>
                    <button type="button" onClick={() => setIsLaterModalOpen(false)} className={styles.cancelBtn}>
                      Cancel
                    </button>
                    <button type="submit" disabled={isSubmitting} className={styles.submitBtn}>
                      {isSubmitting ? 'Creating...' : 'Create'}
                    </button>
                  </div>
                </form>
              )}
          </div>
        </div>
      )}

      <ScheduleMeetingModal
        isOpen={isScheduleOpen}
        onClose={() => setIsScheduleOpen(false)}
        onCreated={onMeetingCreated}
      />
    </div>
  );
}
