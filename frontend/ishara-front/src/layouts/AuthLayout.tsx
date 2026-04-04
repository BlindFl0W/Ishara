import React from 'react';
import { KeyRound } from "lucide-react";
import Logo from '../components/Logo.tsx';
import styles from '../pages/auth/Auth.module.css';

interface AuthLayoutProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  isForgotPassword?: boolean;
}

const AuthLayout = (
  {
    title,
    subtitle,
    children,
    isForgotPassword = false
  }: AuthLayoutProps) => {
  return (
    <div className={styles['auth-page']}>
      <Logo to="/" containerStyle={styles.logo} />

      <div className={styles['auth-container']}>
        {isForgotPassword && (
          <div className={styles['icon-circle']}>
            <KeyRound size={28} />
          </div>
        )}

        <div className={styles['auth-header']}>
          <h2>{title}</h2>
          {subtitle && <p className={styles['auth-subtext']}>{subtitle}</p>}
        </div>
        
        {children}
      </div>
    </div>
  );
}

export default AuthLayout;