import { Outlet } from 'react-router-dom';

/**
 * Layout wrapper for meeting routes.
 * Previously wrapped children in MeetingMediaProvider, but media is now
 * managed internally by LiveKit via the useLiveKitRoom hook.
 */
const MeetingLayout = () => {
  return <Outlet />;
};

export default MeetingLayout;