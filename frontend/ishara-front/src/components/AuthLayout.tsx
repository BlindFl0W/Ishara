import React from 'react';
import '../styles/Auth.css';
import { Logo } from './Logo';

interface AuthLayoutProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export function AuthLayout({ title, subtitle, children }: AuthLayoutProps) {
  return (
    <div className="auth-page">
      {/* Shared Logo */}
      <Logo to="/" style={{ marginBottom: '24px', flexDirection: 'column' }} />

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