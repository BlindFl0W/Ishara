import MeetingCard from "../meeting-card/MeetingCard"
import styles from "./meetings.module.css"
import { useNavigate } from "react-router-dom";

interface MeetingsProps {
  userName: string;
}

const Meetings = ({ userName }: MeetingsProps) => {
  const navigate = useNavigate();

  const handleJoinMeeting = (meetingTitle: string) => {
    navigate('/join-meeting', { state: { meetingCode: meetingTitle,
        userName: userName } });
  };
  return (
    <section className={styles['meetings-section']}>
      <h2>Upcoming Meetings</h2>
      <div className={styles['meetings-grid']}>
        {MeetingsData.map((meeting, index) => (
          <MeetingCard
            key={index}
            title={meeting.title}
            date={meeting.date}
            onClick={() => handleJoinMeeting(meeting.title)}
            disabled={meeting.disabled} 
            actionLabel={meeting.actionLabel}
          />
        ))}
      </div>
    </section>
  )
}

export default Meetings

const MeetingsData = [
  {
    title: 'Project Update',
    date: 'Today at 2:00 PM',
  },
  {
    title: 'Design Workshop',
    date: 'Tomorrow at 11:00 AM',
  },
  {
    title: 'Client Review',
    date: 'Friday at 3:00 PM',
  },
  {
    title: 'Team Standup',
    date: 'Monday at 9:00 AM',
  },
  {
    title: 'Sprint Planning',
    date: 'Tuesday at 10:00 AM',
  },
  {
    title: 'Tech Talk: React 19',
    date: 'Wednesday at 4:00 PM',
  },
  {
    title: 'Quarterly All-Hands',
    date: 'Thursday at 1:00 PM',
    actionLabel: 'Register',
  },
  {
    title: '1:1 with Manager',
    date: 'Friday at 11:30 AM',
  },
  {
    title: 'Bug Triage Session',
    date: 'Next Monday at 2:00 PM',
  },
  {
    title: 'UX Research Share-out',
    date: 'Next Tuesday at 10:30 AM',
  },
  {
    title: 'Backend Architecture Review',
    date: 'Next Wednesday at 1:00 PM',
  },
  {
    title: 'Previous Sprint Retro',
    date: 'Yesterday at 5:00 PM',
    disabled: true,
    actionLabel: 'Ended',
  },
];