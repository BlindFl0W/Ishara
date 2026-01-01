import {useState, useEffect, useRef} from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../button/Button';
import { Logo } from '../../../../components/Logo';
import styles from './Header.module.css'

const Header = () => {
  const navigate = useNavigate();
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const sidebarRef = useRef<HTMLDivElement>(null);
  const firstFocusableRef = useRef<HTMLButtonElement>(null);
  const lastFocusableRef = useRef<HTMLButtonElement>(null);

  // Calculate and set scrollbar width CSS variable
  useEffect(() => {
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    document.documentElement.style.setProperty('--scrollbar-width', `${scrollbarWidth}px`);
  }, []);

  // Prevent scrolling when menu is open
  useEffect(() => {
    if (isMenuOpen) {
      document.documentElement.style.overflow = 'hidden';
      document.body.classList.add('menu-open');
    } else {
      document.documentElement.style.overflow = '';
      document.body.classList.remove('menu-open');
    }

    return () => {
      document.documentElement.style.overflow = '';
      document.body.classList.remove('menu-open');
    }
  }, [isMenuOpen]);

  // Close sidebar when clicking escape key
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMenuOpen(false);
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, []);

  // Auto-close menu if screen becomes Desktop (>900px)
  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth > 900 && isMenuOpen) {
        setIsMenuOpen(false);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isMenuOpen]);

  // Focus trap within sidebar when menu is open
  useEffect(() => {
    if (isMenuOpen && sidebarRef.current) {
      // Focus the first element (close button) when menu opens
      firstFocusableRef.current?.focus();

      // Function to handle Tab key for trapping
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key !== 'Tab') return;

        const focusableElements = sidebarRef.current?.querySelectorAll(
          'a[href], button, input, textarea, select, details, [tabindex]:not([tabindex="-1"])'
        ) as NodeListOf<HTMLElement> | undefined;

        if (!focusableElements || focusableElements.length === 0) return;

        const first = focusableElements[0];
        const last = focusableElements[focusableElements.length - 1];

        if (e.shiftKey) {
          // Shift+Tab: If on first, go to last
          if (document.activeElement === first) {
            e.preventDefault();
            last.focus();
          }
        } else {
          // Tab: If on last, go to first
          if (document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      };

      document.addEventListener('keydown', handleKeyDown);

      // Cleanup listener when menu closes
      return () => {
        document.removeEventListener('keydown', handleKeyDown);
      };
    }
  }, [isMenuOpen]);

  const closeMenu = () => setIsMenuOpen(false);

  const handleLogin = () => {
    closeMenu();
    navigate('/login');
  };

  const handleSignup = () => {
    closeMenu();
    navigate('/register');
  };

  return (
    <header className={isMenuOpen ? styles['menu-open'] : undefined}>
      <nav className={styles['nav-container']}>
        <Logo to='/' />

        <ul className={`${styles['nav-list']} ${styles['nav-list-desktop']}`}>
          <li className={styles['list-item']}><a href="#">About us</a></li>
          <li className={styles['list-item']}><a href="#features">Features</a></li>
          <li className={styles['list-item']}><a href="#footer">Contact us</a></li>
        </ul>

        <div className={`${styles['nav-buttons']} ${styles['nav-buttons-desktop']}`}>
          <Button className="log-in" onClick={() => navigate('/login')}>
            <LoginIcon/>
            <span>Log in</span>
          </Button>

          <Button className="sign-up" onClick={() => navigate('/register')}>
            <SignUpIcon/>
            <span>Sign up</span>
          </Button>
        </div>

        <button
          className={styles['hamburger-btn']}
          onClick={() => setIsMenuOpen(true)}
          aria-label="Open menu"
          aria-expanded={isMenuOpen}
          role="button"
        >
          <MenuIcon />
        </button>

        <div
          className={`${styles.overlay} ${isMenuOpen ? styles.open : ''}`}
          onClick={closeMenu}
          aria-hidden="true"
        />

        <div
          ref={sidebarRef}
          className={`${styles.sidebar} ${isMenuOpen ? styles.open : ''}`}
          role="dialog"
          aria-modal="true"
        >
          <div className={styles['sidebar-header']}>
            <span>Welcome!</span>
            <button
              ref={firstFocusableRef}
              className={styles['close-btn']}
              onClick={closeMenu}
              aria-label="Close menu"
            >
              <CloseIcon />
            </button>
          </div>

          <ul className={styles['nav-list']}>
            <li className={styles['list-item']}><a href="#" onClick={closeMenu}>About us</a></li>
            <li className={styles['list-item']}><a href="#features" onClick={closeMenu}>Features</a></li>
            <li className={styles['list-item']}><a href="#footer" onClick={closeMenu}>Contact us</a></li>
          </ul>

          <div className={styles['nav-buttons']}>
            <Button className="log-in" onClick={handleLogin}>
              <LoginIcon/>
              <span>Log in</span>
            </Button>

            <Button
              ref={lastFocusableRef}
              className="sign-up"
              onClick={handleSignup}
            >
              <SignUpIcon/>
              <span>Sign up</span>
            </Button>
          </div>
        </div>
      </nav>
    </header>
  );
};

export default Header;

const LoginIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"
       xmlns="http://www.w3.org/2000/svg">
    <path
      d="M15.24 22.27H15.11C10.67 22.27 8.53002 20.52 8.16002 16.6C8.12002 16.19 8.42002 15.82 8.84002 15.78C9.25002 15.74 9.62002 16.05 9.66002 16.46C9.95002 19.6 11.43 20.77 15.12 20.77H15.25C19.32 20.77 20.76 19.33 20.76 15.26V8.73998C20.76 4.66998 19.32 3.22998 15.25 3.22998H15.12C11.41 3.22998 9.93002 4.41998 9.66002 7.61998C9.61002 8.02998 9.27002 8.33998 8.84002 8.29998C8.42002 8.26998 8.12001 7.89998 8.15001 7.48998C8.49001 3.50998 10.64 1.72998 15.11 1.72998H15.24C20.15 1.72998 22.25 3.82998 22.25 8.73998V15.26C22.25 20.17 20.15 22.27 15.24 22.27Z"
      fill="currentColor" />
    <path
      d="M14.88 12.75H2C1.59 12.75 1.25 12.41 1.25 12C1.25 11.59 1.59 11.25 2 11.25H14.88C15.29 11.25 15.63 11.59 15.63 12C15.63 12.41 15.3 12.75 14.88 12.75Z"
      fill="currentColor" />
    <path
      d="M12.6501 16.1001C12.4601 16.1001 12.2701 16.0301 12.1201 15.8801C11.8301 15.5901 11.8301 15.1101 12.1201 14.8201L14.9401 12.0001L12.1201 9.18009C11.8301 8.89009 11.8301 8.41009 12.1201 8.12009C12.4101 7.83009 12.8901 7.83009 13.1801 8.12009L16.5301 11.4701C16.8201 11.7601 16.8201 12.2401 16.5301 12.5301L13.1801 15.8801C13.0301 16.0301 12.8401 16.1001 12.6501 16.1001Z"
      fill="currentColor" />
  </svg>
);

const SignUpIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true"
       xmlns="http://www.w3.org/2000/svg">
    <path
      d="M18.5002 20.25H14.5002C14.0902 20.25 13.7502 19.91 13.7502 19.5C13.7502 19.09 14.0902 18.75 14.5002 18.75H18.5002C18.9102 18.75 19.2502 19.09 19.2502 19.5C19.2502 19.91 18.9102 20.25 18.5002 20.25Z"
      fill="currentColor" />
    <path
      d="M16.5002 22.25C16.0902 22.25 15.7502 21.91 15.7502 21.5V17.5C15.7502 17.09 16.0902 16.75 16.5002 16.75C16.9102 16.75 17.2502 17.09 17.2502 17.5V21.5C17.2502 21.91 16.9102 22.25 16.5002 22.25Z"
      fill="currentColor" />
    <path
      d="M12.1602 11.62C12.1302 11.62 12.1102 11.62 12.0802 11.62C12.0302 11.61 11.9602 11.61 11.9002 11.62C9.00019 11.53 6.8102 9.25 6.8102 6.44C6.8002 5.06 7.34019 3.76 8.32019 2.78C9.30019 1.8 10.6002 1.25 11.9902 1.25C14.8502 1.25 17.1802 3.58 17.1802 6.44C17.1802 9.25 14.9902 11.52 12.1902 11.62C12.1802 11.62 12.1702 11.62 12.1602 11.62ZM11.9902 2.75C11.0002 2.75 10.0802 3.14 9.3802 3.83C8.6902 4.53 8.3102 5.45 8.3102 6.43C8.3102 8.43 9.87019 10.05 11.8602 10.11C11.9202 10.1 12.0502 10.1 12.1802 10.11C14.1502 10.02 15.6802 8.41 15.6802 6.43C15.6802 4.41 14.0202 2.75 11.9902 2.75Z"
      fill="currentColor" />
    <path
      d="M11.9902 22.5599C9.95016 22.5599 8.02016 22.0299 6.56016 21.0499C5.17016 20.1199 4.41016 18.8499 4.41016 17.4799C4.41016 16.1099 5.18016 14.8499 6.56016 13.9299C9.55016 11.9299 14.4102 11.9299 17.4002 13.9299C17.7402 14.1599 17.8402 14.6299 17.6102 14.9699C17.3802 15.3199 16.9102 15.4099 16.5702 15.1799C14.0802 13.5199 9.88016 13.5199 7.39016 15.1799C6.43016 15.8199 5.91016 16.6299 5.91016 17.4799C5.91016 18.3299 6.43016 19.1599 7.39016 19.7999C8.60016 20.6099 10.2302 21.0499 11.9802 21.0499C12.3902 21.0499 12.7302 21.3899 12.7302 21.7999C12.7302 22.2099 12.4002 22.5599 11.9902 22.5599Z"
      fill="currentColor" />
  </svg>
);

const MenuIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="3" y1="12" x2="21" y2="12"></line>
    <line x1="3" y1="6" x2="21" y2="6"></line>
    <line x1="3" y1="18" x2="21" y2="18"></line>
  </svg>
);

const CloseIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18"></line>
    <line x1="6" y1="6" x2="18" y2="18"></line>
  </svg>
);