import { Outlet } from 'react-router-dom';
import { MeetingMediaProvider } from '../contexts/MeetingMediaProvider';

const MeetingLayout = () => {
  return (
    <MeetingMediaProvider>
      <Outlet />
    </MeetingMediaProvider>
  );
};

export default MeetingLayout;