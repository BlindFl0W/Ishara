import { Link } from "react-router-dom";
import React from "react";
import '../styles/Logo.css';

interface LogoProps {
  to: string;
  style?: React.CSSProperties;
}

export function Logo({ to, style }: LogoProps) {
  return (
      <div className="logo" style={style}>
          <Link to={to} className="logo-link">
              <i className="fa-solid fa-hands-asl-interpreting"></i>
              <span className="logo-text">Ishara</span>
          </Link>
      </div>
  );
}