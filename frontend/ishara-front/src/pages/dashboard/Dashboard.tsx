import { useState, useEffect, useCallback } from "react";
import Header from "./components/header/Header";
import Meetings from "./components/meetings/Meetings.tsx";
import { authService } from "../../services/auth.service";

export default function Dashboard() {
  const [currentUser, setCurrentUser] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const triggerRefresh = useCallback(() => setRefreshKey(k => k + 1), []);

  // 2. Fetch the real user name on mount
  useEffect(() => {
    const fetchUser = async () => {
      try {
        const user = await authService.getCurrentUser();
        if (user?.username) {
          setCurrentUser(user.username);
        }
      } catch (error) {
        console.error("Failed to fetch user for dashboard:", error);
      }
    };

    fetchUser();
  }, []);

  return (
    <>
      <Header userName={currentUser} onMeetingCreated={triggerRefresh} />
      <Meetings userName={currentUser} refreshKey={refreshKey} />
    </>
  )
}