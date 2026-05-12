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
    const fetchMeetings = async () => {
      try {
        const data = await meetingService.getMyMeetings();
        setMeetings(data);
      } catch (err) {
        console.error('Failed to fetch meetings:', err);
      } finally {
        setIsLoading(false);
      }
    };
    fetchMeetings();
  }, [refreshKey]);

  const handleJoinMeeting = (code: string) => {
    navigate(`/join/${code}`, { state: { userName } });
  };

  return (
    <section className={styles['meetings-section']}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
        <h2>My Meetings</h2>
      </div>

      <div className={styles['meetings-list']}>
        {isLoading ? (
          <div className={styles['empty-state']}>
            <i className="fa-solid fa-spinner fa-spin" style={{ fontSize: '24px', color: 'var(--g-600)' }} />
            <p>Loading meetings...</p>
          </div>
        ) : meetings.length > 0 ? (
          meetings.map((meeting) => (
            <MeetingCard
              key={meeting.id}
              meeting={meeting}
              onJoin={() => handleJoinMeeting(meeting.meetingCode)}
            />
          ))
        ) : (
          <div className={styles['empty-state']}>
            <i className="fa-solid fa-video-slash" style={{ fontSize: '28px', color: 'var(--g-600)', marginBottom: '8px' }} />
            <p>You don't have any meetings yet.</p>
          </div>
        )}
      </div>
    </section>
  );
};

export default Meetings;