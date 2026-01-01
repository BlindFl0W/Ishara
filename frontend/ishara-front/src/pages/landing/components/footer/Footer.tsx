import { Logo } from '../../../../components/Logo';
import styles from './Footer.module.css';

const Footer = () => {
  return (
    <footer id="footer">
      <div className={styles['footer-container']}>

        <div className={styles['footer-top']}>

          <div className={styles['footer-brand']}>
            <Logo to='/' />
            <p className="text-secondary">Breaking language barriers with AI-powered translation for everyone, everywhere.</p>
          </div>

          <nav className={styles['footer-nav-grid']}>
            <div className={styles['footer-col']}>
              <h4>Product</h4>
              <a href="#features">Features</a>
              <a href="#">Pricing</a>
              <a href="#">Download</a>
              <a href="#">Changelog</a>
            </div>

            <div className={styles['footer-col']}>
              <h4>Company</h4>
              <a href="#">About us</a>
              <a href="#">Careers</a>
              <a href="#">Contact</a>
              <a href="#">Blog</a>
            </div>

            <div className={styles['footer-col']}>
              <h4>Legal</h4>
              <a href="#">Privacy Policy</a>
              <a href="#">Terms of Service</a>
              <a href="#">Cookie Policy</a>
            </div>
          </nav>
        </div>

        <div className={styles['footer-bottom']}>
          <p className="text-secondary">&copy; 2024 App Name. All rights reserved.</p>

          <div className={styles['social-links']}>
            <a href="#" aria-label="Twitter">Twitter</a>
            <a href="#" aria-label="LinkedIn">LinkedIn</a>
            <a href="#" aria-label="Instagram">Instagram</a>
          </div>
        </div>

      </div>
    </footer>
  );
};

export default Footer;