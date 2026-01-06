import { Link } from "react-router-dom";
import '../styles/Logo.css';

interface LogoProps {
  to: string;
  containerStyle?: string;
  iconStyle?: string;
  textStyle?: string;
}

const Logo = ({
  to,
  containerStyle,
  iconStyle,
  textStyle,
}: LogoProps) => {
  return (
      <div className={`logo ${containerStyle}`}>
          <Link to={to} className="logo-link">
              <i className={`fa-solid fa-hands-asl-interpreting ${iconStyle}`}></i>
              <span className={textStyle}>Ishara</span>
          </Link>
      </div>
  );
}

export default Logo;