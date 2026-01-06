import './Button.module.css'
import React from "react";
import styles from "./Button.module.css";

interface ButtonProps {
  ref?: React.Ref<HTMLButtonElement>;
  children: React.ReactNode;
  onClick?: () => void;
  type?: 'button' | 'submit' | 'reset';
  className?: string;
}

const Button = ({
  ref,
  className = '', 
  type = 'button', 
  children, 
  ...props 
}: ButtonProps) => {
  return (
    <button
      ref={ref}
      type={type}
      className={`${styles.btn} ${className}`.trim()}
      {...props}
    >
      {children}
    </button>
  );
}

export default Button;