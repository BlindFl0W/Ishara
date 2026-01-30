import { useState, useEffect } from "react";
import Header from "./components/header/Header";
import Meetings from "./components/meetings/Meetings.tsx";
import { useAuthCheck } from "../../components/useAuthCheck.tsx";
import { authService } from "../../services/auth.service";

export default function Dashboard() {
  useAuthCheck();
  const [currentUser, setCurrentUser] = useState("");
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
      <Header userName={currentUser} />
      <Meetings userName={currentUser} />
    </>
  )
}