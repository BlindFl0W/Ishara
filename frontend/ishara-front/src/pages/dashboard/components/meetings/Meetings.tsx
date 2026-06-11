import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import MeetingCard from "../meeting-card/MeetingCard";
import styles from "./meetings.module.css";
import { meetingService } from "../../../../services/meeting.service";
import type { MeetingResponse } from "../../../../types/meeting.types";

interface MeetingsProps {
  userName: string;
  refreshKey?: number;
}

const Meetings = ({ userName, refreshKey }: MeetingsProps) => {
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

  const liveMeetings = meetings.filter(m => m.status === 'ACTIVE');
  const readyMeetings = meetings.filter(m => m.status === 'READY');
  const scheduledMeetings = meetings.filter(m => m.status === 'SCHEDULED');
  const latestMeetings = meetings.filter(m => m.status === 'ENDED').slice(0, 10); // Show max 10 latest

  const renderSection = (title: string, data: MeetingResponse[], iconClass: string) => {
    if (data.length === 0) return null;

    return (
      <div className={styles.categorySection}>
        <h3 className={styles.categoryTitle}>
          <i className={iconClass} style={{ marginRight: '8px' }}></i>
          {title}
        </h3>
        <div className={styles['meetings-list']}>
          {data.map((meeting) => (
            <MeetingCard
              key={meeting.id}
              meeting={meeting}
              currentUserName={userName}
              onJoin={() => handleJoinMeeting(meeting.meetingCode)}
              onStart={() => handleStartMeeting(meeting.meetingCode)}
              onCancel={() => handleCancelMeeting(meeting.meetingCode)}
            />
          ))}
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
          {renderSection('Live Now', liveMeetings, 'fa-solid fa-tower-broadcast')}
          {renderSection('Ready to Start', readyMeetings, 'fa-solid fa-play')}
          {renderSection('Scheduled', scheduledMeetings, 'fa-solid fa-calendar-days')}
          {renderSection('Latest Meetings', latestMeetings, 'fa-solid fa-clock-rotate-left')}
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