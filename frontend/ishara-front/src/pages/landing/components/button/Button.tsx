import './Button.module.css'
import React from "react";
import styles from "./Button.module.css";

interface ButtonProps {
  children: React.ReactNode;
  onClick?: () => void;
  type?: 'button' | 'submit' | 'reset';
  className?: string;
}

export function Button({ 
  className = '', 
  type = 'button', 
  children, 
  ...props 
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`${styles.btn} ${className}`.trim()}
      {...props}
    >
      {children}
    </button>
  );
}