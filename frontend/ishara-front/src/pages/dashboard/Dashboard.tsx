import Header from "./components/header/Header";
import Meetings from "./components/meetings/Meetings.tsx";
import {useAuthCheck} from "../../components/useAuthCheck.tsx";

export default function Dashboard() {
  useAuthCheck();
  const currentUser = "Ziad";
  return (
    <>
      <Header userName={currentUser} />
      <Meetings userName={currentUser} />
    </>
  )
}