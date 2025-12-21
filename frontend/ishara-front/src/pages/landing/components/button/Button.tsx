import './button.css'

export const Btn = ({ children, onClick, type = 'button', className = '' }: {
  children: React.ReactNode,
  onClick?: () => void,
  type?: 'button' | 'submit' | 'reset',
  className?: string
}) => {
  return (
    <button type={type} className={`btn ${className}`} onClick={onClick}>
      {children}
    </button>
  );
}