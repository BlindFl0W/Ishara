import { Outlet } from 'react-router-dom';
import Sidebar from './sidebar/Sidebar.tsx';
import styles from './Home.module.css';
import { useTranslationNotifications } from '../../hooks/useTranslationNotifications.ts';
import TranslationToast from '../../components/toast/TranslationToast.tsx';

export default function HomeLayout() {
  const token = localStorage.getItem('accessToken');
  const { notifications, dismiss } = useTranslationNotifications(token);

  return (
    <div className={styles['app-container']}>
      <Sidebar />
      
      <main className={styles['main-content']}>
        <Outlet /> 
      </main>

      <TranslationToast notifications={notifications} onDismiss={dismiss} />
    </div>
  );
}