import { Outlet } from 'react-router-dom';
import Sidebar from './sidebar/Sidebar.tsx';
import styles from './Home.module.css';
import {useAuthCheck} from "../../components/useAuthCheck.tsx";

export default function HomeLayout() {
  useAuthCheck();

  return (
    <div className={styles['app-container']}>
      <Sidebar />
      
      <main className={styles['main-content']}>
        <Outlet /> 
      </main>
    </div>
  );
}