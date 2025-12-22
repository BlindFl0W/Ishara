import { Route, Routes } from 'react-router-dom'
import { Landing } from './pages/landing/Landing'
import { Login } from './pages/login/Login'
import { Register } from './pages/register/Register'
import { ForgotPassword } from './pages/forgot-password/ForgotPassword'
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
