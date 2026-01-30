import { Route, Routes, Navigate } from 'react-router-dom'
import { lazy, Suspense } from 'react';
import Landing from './pages/landing/Landing'
import Login from './pages/auth/Login.tsx'
import Register from './pages/auth/Register.tsx'
import ForgotPassword from './pages/auth/ForgotPassword.tsx'
import HomeLayout from './pages/main/HomeLayout.tsx'
import JoinMeeting from './pages/JoinMeeting/JoinMeeting.tsx';
import './App.css'
import MeetingRoom from './pages/MeetingRoom/MeetingRoom.tsx';
import ProtectedRoute from "./components/ProtectedRoute.tsx";

const Dashboard = lazy(() => import('./pages/dashboard/Dashboard.tsx'));
const Upload = lazy(() => import('./pages/upload/Upload.tsx'));
const Settings = lazy(() => import('./pages/settings/Settings.tsx'));
const Profile = lazy(() => import('./pages/profile/Profile.tsx'));

function App() {

  return (
    <Routes>
      <Route path='/' element={<Landing />} />
      <Route path='/login' element={<Login />} />
      <Route path='/register' element={<Register />} />
      <Route path='/forgot-password' element={<ForgotPassword />} />

      <Route element={<ProtectedRoute />}>
        <Route path="/join-meeting" element={<JoinMeeting />} />
        <Route path="/meeting-room" element={<MeetingRoom />} />
        <Route path="/dashboard" element={<Navigate to="/home" replace />} />

        <Route path="/home" element={<HomeLayout />} >
          <Route index element={<Suspense fallback={<div>Loading...</div>}><Dashboard /></Suspense>} />
          <Route path="upload" element={<Suspense fallback={<div>Loading...</div>}><Upload /></Suspense>} />
          <Route path="settings" element={<Suspense fallback={<div>Loading...</div>}><Settings /></Suspense>} />
          <Route path="profile" element={<Suspense fallback={<div>Loading...</div>}><Profile /></Suspense>} />
        </Route>
      </Route>
    </Routes>
  )
}

export default App
