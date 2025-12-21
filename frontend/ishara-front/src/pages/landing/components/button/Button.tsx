import './button.css'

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
      className={`btn ${className}`.trim()}
      {...props}
    >
      {children}
    </button>
  );
}