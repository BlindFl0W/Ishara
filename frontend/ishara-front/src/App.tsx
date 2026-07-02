import { Route, Routes, Navigate } from 'react-router-dom'
import {lazy, Suspense} from 'react';
import Landing from './pages/landing/Landing'
import Login from './pages/auth/Login.tsx'
import Register from './pages/auth/Register.tsx'
import ForgotPassword from './pages/auth/ForgotPassword.tsx'
import ResetPassword from './pages/auth/ResetPassword.tsx'
import VerifyEmail from './pages/auth/VerifyEmail.tsx'
import HomeLayout from './pages/main/HomeLayout.tsx'
import JoinMeeting from './pages/JoinMeeting/JoinMeeting.tsx';
import MeetingRoom from './pages/MeetingRoom/MeetingRoom.tsx';
import ProtectedRoute from "./components/ProtectedRoute.tsx";
import LoadingSpinner from "./components/LoadingSpinner.tsx";
import MeetingLayout from "./layouts/MeetingLayout.tsx";
import './App.css'

const Dashboard = lazy(() => import('./pages/dashboard/Dashboard.tsx'));
const Upload = lazy(() => import('./pages/upload/Upload.tsx'));
const Settings = lazy(() => import('./pages/settings/Settings.tsx'));
const LanguageSettings = lazy(() => import('./pages/settings/LanguageSettings.tsx'));
const AccountSettings = lazy(() => import('./pages/settings/AccountSettings.tsx'));
const Appearance = lazy(() => import('./pages/settings/Appearance.tsx'));
const Profile = lazy(() => import('./pages/profile/Profile.tsx'));
const History = lazy(() => import('./pages/history/History.tsx'));
const MeetingSummary = lazy(() => import('./pages/meeting-summary/MeetingSummary.tsx'));

// Loading component
const LoadingFallback = () => (
  <LoadingSpinner />
);

function App() {
  return (
    <Routes>
      {/* Public routes */}
      <Route path='/' element={<Landing />} />
      <Route path='/login' element={<Login />} />
      <Route path='/register' element={<Register />} />
      <Route path='/forgot-password' element={<ForgotPassword />} />
      <Route path='/reset-password' element={<ResetPassword />} />
      <Route path='/verify-email' element={<VerifyEmail />} />

      {/* Protected routes */}
      <Route element={<ProtectedRoute />}>
        <Route element={<MeetingLayout />}>
          <Route path="/join/:code" element={<JoinMeeting />} />
          <Route path="/meeting/:code" element={<MeetingRoom />} />
        </Route>
        <Route
          path="/meetings/:code/summary"
          element={
            <Suspense fallback={<LoadingFallback />}>
              <MeetingSummary />
            </Suspense>
          }
        />
        <Route path="/dashboard" element={<Navigate to="/home" replace />} />

        <Route path="/home" element={<HomeLayout />}>
          <Route
            index
            element={
              <Suspense fallback={<LoadingFallback />}>
                <Dashboard />
              </Suspense>
            }
          />

          <Route
            path="upload"
            element={
              <Suspense fallback={<LoadingFallback />}>
                <Upload />
              </Suspense>
            }
          />

          <Route
            path="upload/history"
            element={
              <Suspense fallback={<LoadingFallback />}>
                <History />
              </Suspense>
            }
          />

          <Route
            path="profile"
            element={
              <Suspense fallback={<LoadingFallback />}>
                <Profile />
              </Suspense>
            }
          />

          <Route
            path="settings"
            element={
              <Suspense fallback={<LoadingFallback />}>
                <Settings />
              </Suspense>
            }
          />

          <Route
            path="settings/language"
            element={
              <Suspense fallback={<LoadingFallback />}>
                <LanguageSettings />
              </Suspense>
            }
          />

          <Route
            path="settings/account"
            element={
              <Suspense fallback={<LoadingFallback />}>
                <AccountSettings />
              </Suspense>
            }
          />

          <Route
            path="settings/appearance"
            element={
              <Suspense fallback={<LoadingFallback />}>
                <Appearance />
              </Suspense>
            }
          />
        </Route>
      </Route>

      {/* 404 Not Found */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default App
