import { MeetingCard } from "../meeting-card/MeetingCard"
import "./meetings.css"

const Meetings = () => {
  return (
    <section className="meetings-section">
      <h2>Upcoming Meetings</h2>
      <div className="meetings-grid">
        {MeetingsData.map((meeting, index) => (
          <MeetingCard
            key={index}
            title={meeting.title}
            date={meeting.date}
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
    date: 'Wednesday at 2:00 PM',
  },
  {
    title: 'Design Workshop',
    date: 'Tuesday at 11:00 AM',
  },
  {
    title: 'Client Review',
    date: 'Friday at 3:00 PM',
  },
  {
    title: 'Team Standup',
    date: 'Monday at 9:00 AM',
  },
]