import Footer from './components/footer/footer';
import Header from './components/header/header';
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