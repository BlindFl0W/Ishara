import Header from "./components/header/Header";
import Meetings from "./components/meetings/Meetings.tsx";

export default function Dashboard() {
  const currentUser = "Ziad";
  return (
    <>
      <Header userName={currentUser} />
      <Meetings userName={currentUser} />
    </>
  )
}