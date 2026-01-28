import { Link } from "react-router-dom";
import styles from "./LobbyHeader.module.css";

const LobbyHeader = () => {
  return (
    <header className={styles["page-header"]}>
      <Link to="/home" className={styles["logo-link"]}>
        <i className="fa-solid fa-hands-asl-interpreting"></i>
        <span className="logo-text">Ishara</span>
      </Link>
    </header>
  );
};

export default LobbyHeader;
