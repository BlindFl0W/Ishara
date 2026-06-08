import { useState } from 'react';
import styles from './meeting-card.module.css';
import type { MeetingResponse } from '../../../../types/meeting.types';

interface MeetingCardProps {
  meeting: MeetingResponse;
  onJoin: () => void;
}

// Helper: pick the best date to display
function getDisplayDate(m: MeetingResponse): Date | null {
  const raw = m.actualStartTime || m.startTime || m.createdAt;
  if (!raw) return null;
  const d = new Date(raw);
  return isNaN(d.getTime()) ? null : d;
}

function formatDate(d: Date): string {
  return d.toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
}

function formatTime(d: Date): string {
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function formatDuration(start: Date, end: Date): string {
  const mins = Math.round((end.getTime() - start.getTime()) / 60000);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

const STATUS_CONFIG = {
  CREATED:   { label: 'Ready',     cls: 'status-scheduled' },
  ACTIVE:    { label: 'Live',      cls: 'status-active' },
  SCHEDULED: { label: 'Scheduled', cls: 'status-scheduled' },
  ENDED:     { label: 'Ended',     cls: 'status-ended' },
} as const;

export default function MeetingCard({ meeting, onJoin }: MeetingCardProps) {
  const [expanded, setExpanded] = useState(false);

  const displayDate = getDisplayDate(meeting);
  const endDate     = meeting.endTime ? new Date(meeting.endTime) : null;
  const status      = STATUS_CONFIG[meeting.status] ?? { label: meeting.status, cls: 'status-ended' };
  const isJoinable  = meeting.status !== 'ENDED';

  return (
    <article className={`${styles.card} ${expanded ? styles['card--open'] : ''}`}>
      {/* ── Header row ── */}
      <button
        className={styles['card-header']}
        onClick={() => setExpanded(v => !v)}
        aria-expanded={expanded}
      >
        {/* Left: icon + title block */}
        <div className={styles['card-left']}>
          <div className={`${styles['type-badge']} ${meeting.type === 'INSTANT' ? styles['type-instant'] : styles['type-scheduled']}`}>
            {meeting.type === 'INSTANT'
              ? <i className="fa-solid fa-bolt" />
              : <i className="fa-solid fa-calendar-days" />}
          </div>

          <div className={styles['card-info']}>
            <span className={styles.title}>{meeting.title}</span>
            <span className={styles.sub}>
              {displayDate ? formatDate(displayDate) : 'Date unknown'}
              {displayDate && <> &middot; {formatTime(displayDate)}</>}
            </span>
          </div>
        </div>

        {/* Right: chips + chevron */}
        <div className={styles['card-right']}>
          <span className={`${styles['status-chip']} ${styles[status.cls]}`}>{status.label}</span>
          <span className={styles['participant-chip']}>
            <i className="fa-solid fa-user-group" />
            {meeting.participantCount}
          </span>
          <i className={`fa-solid fa-chevron-down ${styles.chevron} ${expanded ? styles['chevron--open'] : ''}`} />
        </div>
      </button>

      {/* ── Expandable detail panel ── */}
      <div className={`${styles['card-body']} ${expanded ? styles['card-body--open'] : ''}`}>
        <div className={styles['detail-grid']}>
          {/* Code */}
          <div className={styles['detail-item']}>
            <span className={styles['detail-label']}>Meeting code</span>
            <code className={styles['detail-value']}>{meeting.meetingCode}</code>
          </div>

          {/* Host */}
          <div className={styles['detail-item']}>
            <span className={styles['detail-label']}>Host</span>
            <span className={styles['detail-value']}>{meeting.host?.username ?? '—'}</span>
          </div>

          {/* Start time */}
          {displayDate && (
            <div className={styles['detail-item']}>
              <span className={styles['detail-label']}>
                {meeting.type === 'INSTANT' ? 'Started at' : 'Scheduled start'}
              </span>
              <span className={styles['detail-value']}>
                {formatDate(displayDate)}, {formatTime(displayDate)}
              </span>
            </div>
          )}

          {/* End time */}
          {endDate && !isNaN(endDate.getTime()) && (
            <div className={styles['detail-item']}>
              <span className={styles['detail-label']}>Scheduled end</span>
              <span className={styles['detail-value']}>
                {formatDate(endDate)}, {formatTime(endDate)}
              </span>
            </div>
          )}

          {/* Duration (only if both dates known) */}
          {displayDate && endDate && !isNaN(endDate.getTime()) && (
            <div className={styles['detail-item']}>
              <span className={styles['detail-label']}>Duration</span>
              <span className={styles['detail-value']}>{formatDuration(displayDate, endDate)}</span>
            </div>
          )}

          {/* Participants */}
          <div className={styles['detail-item']}>
            <span className={styles['detail-label']}>
              {meeting.status === 'ENDED' ? 'Total joined' : 'Active participants'}
            </span>
            <span className={styles['detail-value']}>{meeting.participantCount}</span>
          </div>

          {/* Description */}
          {meeting.description && (
            <div className={`${styles['detail-item']} ${styles['detail-item--full']}`}>
              <span className={styles['detail-label']}>Description</span>
              <span className={styles['detail-value']}>{meeting.description}</span>
            </div>
          )}
        </div>

        {/* Action */}
        {isJoinable && (
          <button className={styles['join-btn']} onClick={onJoin}>
            <i className="fa-solid fa-video" />
            Join Meeting
          </button>
        )}
      </div>
    </article>
  );
}
