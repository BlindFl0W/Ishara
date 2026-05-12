import React, { useState } from "react";
import styles from "./header.module.css";
import { useNavigate } from "react-router-dom";
import CreateMeetingModal from "../meetings/CreateMeetingModal";
import { meetingService } from "../../../../services/meeting.service";

interface HeaderProps {
  userName: string;
  onMeetingCreated?: () => void;
}

const Header = ({ userName, onMeetingCreated }: HeaderProps) => {
  const [searchValue, setSearchValue] = useState("");
  const navigate = useNavigate();

  const [isModalOpen, setIsModalOpen] = useState(false);

  const handleJoin = () => {
    const code = searchValue.trim();
    if (!code) return;

    navigate(`/join/${code}`, {
      state: { userName },
    });
  };

  const onFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleJoin();
  };

  const handleCreateMeetingSubmit = async (data: unknown, type: 'instant' | 'scheduled') => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const requestData = data as any;
    if (type === 'instant') {
        const res = await meetingService.createInstantMeeting(requestData);
        navigate(`/join/${res.meetingCode}`, { state: { userName } });
    } else {
        await meetingService.createScheduledMeeting(requestData as import('../../../../types/meeting.types').CreateScheduledMeetingRequest);
        onMeetingCreated?.();
    }
  };

  return (
    <section className={styles['main-header']}>
      <h1>Welcome back, {userName}</h1>
      <div className={styles['header-actions']}>
        <button 
            className={`${styles.btn} ${styles['btn--primary']}`}
            onClick={() => setIsModalOpen(true)}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }} 
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <path
              d="M16 12.75H8C7.59 12.75 7.25 12.41 7.25 12C7.25 11.59 7.59 11.25 8 11.25H16C16.41 11.25 16.75 11.59 16.75 12C16.75 12.41 16.41 12.75 16 12.75Z"
              fill="#FAFBFC"
            />
            <path
              d="M12 16.75C11.59 16.75 11.25 16.41 11.25 16V8C11.25 7.59 11.59 7.25 12 7.25C12.41 7.25 12.75 7.59 12.75 8V16C12.75 16.41 12.41 16.75 12 16.75Z"
              fill="#FAFBFC"
            />
          </svg>
          <span>New Meeting</span>
        </button>

        <form className={styles['search-wrapper']} onSubmit={onFormSubmit}>
          <div className={styles['search-bar']}>
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M16.5 20.75H7.5C6.75 20.75 6.2 20.72 5.73 20.65C2.41 20.29 1.75 18.3 1.75 15V9C1.75 5.7 2.41 3.71 5.76 3.34C6.2 3.28 6.75 3.25 7.5 3.25H16.5C17.25 3.25 17.8 3.28 18.27 3.35C21.59 3.71 22.25 5.7 22.25 9V15C22.25 18.3 21.59 20.29 18.24 20.66C17.8 20.72 17.25 20.75 16.5 20.75ZM7.5 4.75C6.82 4.75 6.34 4.78 5.95 4.83C3.92 5.06 3.25 5.69 3.25 9V15C3.25 18.31 3.92 18.94 5.92 19.17C6.34 19.23 6.82 19.25 7.5 19.25H16.5C17.18 19.25 17.66 19.22 18.05 19.17C20.08 18.95 20.75 18.31 20.75 15V9C20.75 5.69 20.08 5.06 18.08 4.83C17.66 4.77 17.18 4.75 16.5 4.75H7.5Z"
                fill="#646973"
              />
              <path
                d="M17 10.75H13.5C13.09 10.75 12.75 10.41 12.75 10C12.75 9.59 13.09 9.25 13.5 9.25H17C17.41 9.25 17.75 9.59 17.75 10C17.75 10.41 17.41 10.75 17 10.75Z"
                fill="#646973"
              />
              <path
                d="M7.1001 11C6.5501 11 6.1001 10.55 6.1001 10C6.1001 9.45 6.5401 9 7.1001 9C7.6501 9 8.1001 9.45 8.1001 10C8.1001 10.55 7.6601 11 7.1001 11Z"
                fill="#646973"
              />
              <path
                d="M17 16.25H7.02001C6.61001 16.25 6.26001 15.91 6.26001 15.5C6.26001 15.09 6.59001 14.75 7.00001 14.75H17C17.41 14.75 17.75 15.09 17.75 15.5C17.75 15.91 17.41 16.25 17 16.25Z"
                fill="#646973"
              />
            </svg>
            <input
              type="text"
              className={styles['search-input']}
              placeholder="Enter code or link"
              aria-label="Meeting code or link"
              value={searchValue}
              onChange={(e) => setSearchValue(e.target.value)}
            />
          </div>
          <button
            type="submit"
            className={`${styles.btn} ${styles['btn--join']} ${searchValue.trim().length > 0 ? styles.active : ''}`}
            disabled={searchValue.trim().length === 0}
            aria-label="Join meeting"
          >
            Join
          </button>
        </form>
      </div>
      <CreateMeetingModal 
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSubmit={handleCreateMeetingSubmit}
      />
    </section>
  );
}

export default Header;