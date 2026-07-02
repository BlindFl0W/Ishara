import { Outlet } from 'react-router-dom';
import Sidebar from './sidebar/Sidebar.tsx';
import styles from './Home.module.css';
import { TranslationLiveProvider, useTranslationLive } from '../../contexts/TranslationLiveContext.tsx';
import TranslationToast from '../../styles/TranslationToast.tsx';
import { apiClient } from '../../services/api';

/** Renders the translation toast feed from the live context (must be a child of the provider). */
function TranslationToastHost() {
  const { notifications, dismiss } = useTranslationLive();
  return <TranslationToast notifications={notifications} onDismiss={dismiss} />;
}

export default function HomeLayout() {
  const token = apiClient.getAccessToken();

  return (
    <TranslationLiveProvider token={token}>
      <div className={styles['app-container']}>
        <Sidebar />

        <main className={styles['main-content']}>
          <Outlet />
        </main>

        <TranslationToastHost />
      </div>
    </TranslationLiveProvider>
  );
}
