import { Link, Route, Routes } from 'react-router-dom';
import OfficesPage from '../features/admin/OfficesPage.jsx';
import UserManagementPage from '../features/admin/UserManagementPage.jsx';
import ApprovalsPage from '../features/approvals/ApprovalsPage.jsx';
import AuditLogsPage from '../features/audit/AuditLogsPage.jsx';
import AdminLoginPage from '../features/auth/AdminLoginPage.jsx';
import ForgotPasswordPage from '../features/auth/ForgotPasswordPage.jsx';
import LoginPage from '../features/auth/LoginPage.jsx';
import ProfilePage from '../features/auth/ProfilePage.jsx';
import SignupPage from '../features/auth/SignupPage.jsx';
import BookResourcePage from '../features/bookings/BookResourcePage.jsx';
import MyBookingsPage from '../features/bookings/MyBookingsPage.jsx';
import DashboardPage from '../features/dashboard/DashboardPage.jsx';
import LandingPage from '../features/home/LandingPage.jsx';
import ResourcesPage from '../features/resources/ResourcesPage.jsx';
import TeamBookingsPage from '../features/team/TeamBookingsPage.jsx';
import DashboardLayout from '../layouts/DashboardLayout.jsx';
import MainLayout from '../layouts/MainLayout.jsx';
import { ROUTE_ROLE_ACCESS } from '../utils/roleUtils.js';
import ProtectedRoute from './ProtectedRoute.jsx';
import RoleRoute from './RoleRoute.jsx';

function NotFoundPage() {
  return (
    <section className="not-found">
      <h1>Page not found</h1>
      <p>The page you requested does not exist.</p>
      <Link to="/" className="not-found__link">
        Return to home
      </Link>
    </section>
  );
}

export default function AppRoutes() {
  return (
    <Routes>
      <Route element={<MainLayout />}>
        <Route index element={<LandingPage />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="admin" element={<AdminLoginPage />} />
        <Route path="signup" element={<SignupPage />} />
        <Route path="forgot-password" element={<ForgotPasswordPage />} />
      </Route>

      <Route
        element={
          <ProtectedRoute>
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="offices" element={<OfficesPage />} />
        <Route path="resources" element={<ResourcesPage />} />
        <Route
          path="book"
          element={
            <RoleRoute allowedRoles={ROUTE_ROLE_ACCESS['/book']}>
              <BookResourcePage />
            </RoleRoute>
          }
        />
        <Route
          path="bookings/me"
          element={
            <RoleRoute allowedRoles={ROUTE_ROLE_ACCESS['/bookings/me']}>
              <MyBookingsPage />
            </RoleRoute>
          }
        />
        <Route
          path="bookings/team"
          element={
            <RoleRoute allowedRoles={ROUTE_ROLE_ACCESS['/bookings/team']}>
              <TeamBookingsPage />
            </RoleRoute>
          }
        />
        <Route
          path="approvals"
          element={
            <RoleRoute allowedRoles={ROUTE_ROLE_ACCESS['/approvals']}>
              <ApprovalsPage />
            </RoleRoute>
          }
        />
        <Route
          path="users"
          element={
            <RoleRoute allowedRoles={ROUTE_ROLE_ACCESS['/users']}>
              <UserManagementPage />
            </RoleRoute>
          }
        />
        <Route
          path="audit-logs"
          element={
            <RoleRoute allowedRoles={ROUTE_ROLE_ACCESS['/audit-logs']}>
              <AuditLogsPage />
            </RoleRoute>
          }
        />
        <Route path="profile" element={<ProfilePage />} />
      </Route>

      <Route element={<MainLayout />}>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
