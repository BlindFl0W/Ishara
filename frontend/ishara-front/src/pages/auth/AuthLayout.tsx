import React from 'react';
import { Logo } from '../../components/Logo.tsx';
import styles from './Auth.module.css';

interface AuthLayoutProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export function AuthLayout({ title, subtitle, children }: AuthLayoutProps) {
  return (
    <div className={styles['auth-page']}>
      {/* Shared Logo */}
      <Logo to="/" style={{ marginBottom: '24px', flexDirection: 'column' }} />

      {/* Shared Card Container */}
      <div className={styles['auth-container']}>
        <div className={styles['auth-header']}>
          <h2>{title}</h2>
          {subtitle && <p className={styles['auth-subtext']}>{subtitle}</p>}
        </div>
        
        {children}
      </div>
    </div>
  );
}