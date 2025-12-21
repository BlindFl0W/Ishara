import React from 'react';
import { Link } from 'react-router-dom';
import '../styles/Auth.css';

interface AuthLayoutProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export function AuthLayout({ title, subtitle, children }: AuthLayoutProps) {
  return (
    <div className="auth-page">
      {/* Shared Logo */}
      <div className="logo" style={{ marginBottom: '24px' }}>
        <Link to="/" className="logo-link" style={{ fontSize: '28px' }}>
          <span>Ishara</span>
        </Link>
      </div>

      {/* Shared Card Container */}
      <div className="auth-container">
        <div className="auth-header">
          <h2>{title}</h2>
          {subtitle && <p className="auth-subtext">{subtitle}</p>}
        </div>
        
        {children}
      </div>
    </div>
  );
}