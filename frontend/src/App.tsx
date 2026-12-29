import { Navigate, Route, Routes } from 'react-router-dom'
import { RequireAuth } from './auth'
import Layout from './components/Layout'
import Account from './pages/Account'
import Admins from './pages/Admins'
import AnnouncementDetail from './pages/AnnouncementDetail'
import AnnouncementForm from './pages/AnnouncementForm'
import Announcements from './pages/Announcements'
import Availability from './pages/Availability'
import Login from './pages/Login'
import Shortfall from './pages/Shortfall'

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<Shortfall />} />
        <Route path="announcements" element={<Navigate to="/announcements/friday" replace />} />
        <Route path="announcements/new" element={<AnnouncementForm />} />
        <Route path="announcements/friday" element={<Announcements />} />
        <Route path="announcements/sunday" element={<Announcements />} />
        <Route path="announcements/events" element={<Announcements />} />
        <Route path="announcements/:id" element={<AnnouncementDetail tab="roster" />} />
        <Route path="announcements/:id/pairings" element={<AnnouncementDetail tab="pairings" />} />
        <Route path="announcements/:id/edit" element={<AnnouncementForm key="edit" />} />
        <Route path="availability" element={<Availability />} />
        <Route path="availability/:pollId" element={<Availability />} />
        <Route path="admins" element={<Admins />} />
        <Route path="account" element={<Account />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
