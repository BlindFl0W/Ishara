import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import MeetingCard from "../meeting-card/MeetingCard";
import styles from "./meetings.module.css";
import { meetingService } from "../../../../services/meeting.service";
import type { MeetingResponse } from "../../../../types/meeting.types";

interface MeetingsProps {
  userName: string;
  currentUserId: number | null;
  refreshKey?: number;
}

const Meetings = ({ userName, currentUserId, refreshKey }: MeetingsProps) => {
  const navigate = useNavigate();
  const [meetings, setMeetings] = useState<MeetingResponse[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    fetchMeetings();
  }, [refreshKey]);

  const fetchMeetings = async () => {
    try {
      const data = await meetingService.getMyMeetings();
      // Sort by creation date descending
      data.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setMeetings(data);
    } catch (err) {
      console.error('Failed to fetch meetings:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleJoinMeeting = (code: string) => {
    navigate(`/join/${code}`, { state: { userName } });
  };

  const handleStartMeeting = async (code: string) => {
    try {
      await meetingService.startMeeting(code);
      navigate(`/join/${code}`, { state: { userName } });
    } catch (err) {
      console.error('Failed to start meeting:', err);
    }
  };

  const handleCancelMeeting = async (code: string) => {
    try {
      await meetingService.cancelMeeting(code);
      // Remove from list or change status locally
      setMeetings(prev => prev.filter(m => m.meetingCode !== code));
    } catch (err) {
      console.error('Failed to cancel meeting:', err);
    }
  };

  const liveMeetings = meetings.filter(m => m.status === 'ACTIVE' && m.host.id !== currentUserId);
  const readyMeetings = meetings.filter(m => m.status === 'READY');
  const scheduledMeetings = meetings.filter(m => m.status === 'SCHEDULED');
  const hostedMeetings = meetings.filter(m => m.host.id === currentUserId && (m.status === 'ACTIVE' || m.status === 'ENDED'));
  const latestMeetings = meetings.filter(m => m.status === 'ENDED' && m.host.id !== currentUserId).slice(0, 10);

  const Section = ({ title, data, iconClass }: { title: string, data: MeetingResponse[], iconClass: string }) => {
    const [isOpen, setIsOpen] = useState(true);

    if (data.length === 0) return null;

    return (
      <div className={styles.categorySection}>
        <button 
          className={styles.categoryHeaderBtn} 
          onClick={() => setIsOpen(!isOpen)}
          aria-expanded={isOpen}
        >
          <div className={styles.categoryTitleGroup}>
            <i className={iconClass}></i>
            <h3 className={styles.categoryTitle}>{title}</h3>
            <span className={styles.countBadge}>{data.length}</span>
          </div>
          <i className={`fa-solid fa-chevron-down ${styles.sectionChevron} ${isOpen ? styles.sectionChevronOpen : ''}`}></i>
        </button>
        <div className={`${styles.sectionBody} ${isOpen ? styles.sectionBodyOpen : ''}`}>
          <div className={styles['meetings-list']}>
            {data.map((meeting) => (
              <MeetingCard
                key={meeting.id}
                meeting={meeting}
                currentUserId={currentUserId}
                onJoin={() => handleJoinMeeting(meeting.meetingCode)}
                onStart={() => handleStartMeeting(meeting.meetingCode)}
                onCancel={() => handleCancelMeeting(meeting.meetingCode)}
              />
            ))}
          </div>
        </div>
      </div>
    );
  };

  return (
    <section className={styles['meetings-section']}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
        <h2>My Meetings</h2>
      </div>

      {isLoading ? (
        <div className={styles['empty-state']}>
          <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '24px', color: 'var(--g-600)' }} />
          <p>Loading meetings...</p>
        </div>
      ) : meetings.length > 0 ? (
        <div className={styles.categoriesContainer}>
          <Section title="Live Now" data={liveMeetings} iconClass="fa-solid fa-tower-broadcast" />
          <Section title="Ready to Start" data={readyMeetings} iconClass="fa-solid fa-play" />
          <Section title="Scheduled" data={scheduledMeetings} iconClass="fa-solid fa-calendar-days" />
          <Section title="Hosted by Me" data={hostedMeetings} iconClass="fa-solid fa-crown" />
          <Section title="Latest Meetings" data={latestMeetings} iconClass="fa-solid fa-clock-rotate-left" />
        </div>
      ) : (
        <div className={styles['empty-state']}>
          <i className="fa-solid fa-video-slash" style={{ fontSize: '28px', color: 'var(--g-600)', marginBottom: '8px' }} />
          <p>You don't have any meetings yet.</p>
        </div>
      )}
    </section>
  );
};

export default Meetings;