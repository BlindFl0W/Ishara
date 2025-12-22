import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import '../styles/HomeLayout.css';

export function HomeLayout() {
  return (
    <div className="app-container">
      <Sidebar />
      
      <main className="main-content">
        <Outlet /> 
      </main>
    </div>
  );
}