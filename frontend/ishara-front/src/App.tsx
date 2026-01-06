import { Route, Routes } from 'react-router-dom'
import { Landing } from './pages/landing/Landing'
import { Login } from './pages/auth/Login.tsx'
import { Register } from './pages/auth/Register.tsx'
import { ForgotPassword } from './pages/auth/ForgotPassword.tsx'
import { HomeLayout } from './components/HomeLayout'
import { DashBoard } from './pages/dashboard/DashBoard'
import './App.css'

function App() {

  return (
    <Routes>
      <Route path='/' element={<Landing />} />
      <Route path='/login' element={<Login />} />
      <Route path='/register' element={<Register />} />
      <Route path='/forgot-password' element={<ForgotPassword />} />

      <Route path="/home" element={<HomeLayout />}>
        <Route index element={<DashBoard />} />
      </Route>
    </Routes>
  )
}

export default App
