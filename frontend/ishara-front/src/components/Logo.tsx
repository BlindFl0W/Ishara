import { Link } from "react-router-dom";
import '../styles/Logo.css';

interface LogoProps {
  to: string;
  style?: React.CSSProperties;
}

export function Logo({ to, style }: LogoProps) {
  return (
    <Link to={to} className="logo" style={style}>
      <i className="fa-solid fa-hands-asl-interpreting"></i>
      <span className="logo-text">Ishara</span>
    </Link>
  );
}