import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import NavIcon from '../../components/NavIcon.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentMeta } from '../../hooks/useDocumentMeta.js';
import { fetchMeContext } from '../../services/authService.js';
import { validateLoginForm } from '../../validations/authValidation.js';

export default function AdminLoginPage() {
  const { login, logout, isConfigured } = useAuth();
  useDocumentMeta({
    title: 'Admin Portal — Room & Equipment Booking System',
    description: 'Administrator sign in portal.',
    robots: 'noindex, nofollow',
  });
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    const errors = validateLoginForm({ email, password });
    setFieldErrors(errors);
    setFormError('');

    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      const authData = await login({ email: email.trim(), password });
      const accessToken = authData?.session?.access_token;

      if (!accessToken) {
        setFormError('Unable to verify session token. Please try again.');
        return;
      }

      // Verify live server-backed role via GET /api/v1/me before granting Admin portal entry
      const me = await fetchMeContext({ accessToken });
      const role = me?.activeTenant?.role;

      if (role !== 'ADMIN') {
        await logout();
        setFormError(
          `Access denied. Your account role (${role || 'none'}) does not have Administrator access. Please sign in through the User Portal.`
        );
        return;
      }

      navigate('/users', { replace: true });
    } catch (err) {
      await logout().catch(() => {});
      setFormError(
        err?.message || 'Unable to sign in to the Admin Portal. Please check your credentials.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="auth-card auth-card--admin" aria-labelledby="admin-login-heading">
      <div className="admin-login-badge">
        <NavIcon name="shield" size={14} />
        Administrator Portal
      </div>
      <h1 id="admin-login-heading" className="auth-card__title">Admin Sign in</h1>
      <p className="auth-card__subtitle">
        Manage company users, roles, offices, resources, and audit logs. Role access is verified server-side.
      </p>

      {!isConfigured && (
        <div className="alert alert--warning" role="alert">
          Supabase Auth environment variables are not configured yet in <code>frontend/.env</code>.
        </div>
      )}

      {formError && (
        <div className="alert alert--error" role="alert">
          {formError}
        </div>
      )}

      <form onSubmit={handleSubmit} className="auth-form" noValidate>
        <div className="form-field">
          <label htmlFor="admin-email">Admin Email</label>
          <input
            id="admin-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
        </div>

        <div className="form-field">
          <label htmlFor="admin-password">Password</label>
          <input
            id="admin-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          {fieldErrors.password && <span className="field-error">{fieldErrors.password}</span>}
        </div>

        <button type="submit" className="btn btn--primary" disabled={submitting}>
          {submitting ? 'Verifying admin access...' : 'Sign in as Admin'}
        </button>
      </form>

      <div className="auth-card__links">
        <Link to="/login">User Portal Sign in</Link>
        <Link to="/forgot-password">Forgot password?</Link>
      </div>
    </section>
  );
}
