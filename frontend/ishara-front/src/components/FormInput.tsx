import React, { useState } from 'react';
import { Eye, EyeOff, type LucideIcon } from 'lucide-react';
import type { UseFormRegisterReturn } from 'react-hook-form';
import "../styles/FormInput.css"

interface SelectOption {
  value: string;
  label: string;
}

interface FormInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  registration: UseFormRegisterReturn; // This connects to React Hook Form
  error?: string;
  icon?: LucideIcon; // Optional icon for left side
  type?: 'text' | 'email' | 'password' | 'select';
  options?: SelectOption[]; // For select type
}

const FormInput = ({
  label,
  registration,
  error,
  icon: Icon,
  type = 'text',
  options,
  className = '',
  ...props
}: FormInputProps) => {
  // Internal state for password toggling
  const [showPassword, setShowPassword] = useState(false);
  const isPassword = type === 'password';
  const isSelect = type === 'select';
  const currentType = isPassword ? (showPassword ? 'text' : 'password') : type;

  return (
    <div className="form-group">
      <label htmlFor={props.id}>{label}</label>

      <div className={`input-wrapper ${Icon ? 'has-icon-left' : ''} ${isPassword ? 'has-icon-right' : ''}`}>

        {/* Left Icon (Optional) */}
        {Icon && <Icon className="input-icon-left" size={20} />}

        {isSelect ? (
          /* --- RENDER SELECT --- */
          <select
            className={`${error ? 'input-error' : ''} ${className}`}
            {...registration}
            {...props as React.SelectHTMLAttributes<HTMLSelectElement>}
          >
            {options?.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        ) : (
          /* --- RENDER INPUT --- */
          <input
            type={currentType}
            className={`${error ? 'input-error' : ''} ${className}`}
            {...registration}
            {...props as React.InputHTMLAttributes<HTMLInputElement>}
          />
        )}

        {/* Password Toggle Button (Only renders if type is password) */}
        {isPassword && (
          <button
            type="button"
            className="input-icon-right"
            onClick={() => setShowPassword(!showPassword)}
            tabIndex={-1}
          >
            {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
        )}
      </div>

      {error && <span className="error-msg">{error}</span>}
    </div>
  );
}

export default FormInput;