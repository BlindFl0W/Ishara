import { Link } from "react-router-dom";
import "./LobbyHeader.css";

const LobbyHeader = () => {
  return (
    <header className="page-header">
      <Link to="/home" className="logo-link">
        <i className="fa-solid fa-hands-asl-interpreting"></i>
        <span className="logo-text">Ishara</span>
      </Link>
    </header>
  );
};

export default LobbyHeader;
