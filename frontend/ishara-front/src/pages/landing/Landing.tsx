import Footer from './components/footer/Footer';
import Header from './components/header/Header';
import MainSection from './components/main-section/MainSection';
import styles from './Landing.module.css';

export default function Landing() {
  return (
    <div className={styles['landing-page']}>
      <Header />

      <MainSection />

      <Footer />      
    </div>
  );
}