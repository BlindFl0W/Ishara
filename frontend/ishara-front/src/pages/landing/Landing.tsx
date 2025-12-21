import Footer from './components/footer/Footer';
import Header from './components/header/Header';
import MainSection from './components/main-section/MainSection';
import './landing.css';

export function Landing() {
  return (
    <div className="landing-page">
      <Header />

      <MainSection />

      <Footer />      
    </div>
  );
}