import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.js';
import { validateSignupForm } from '../../validations/authValidation.js';

export default function SignupPage() {
  const { signup, isConfigured } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    const errors = validateSignupForm({ fullName, email, password });
    setFieldErrors(errors);
    setFormError('');
    setSuccessMessage('');

    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      const data = await signup({
        fullName: fullName.trim(),
        email: email.trim(),
        password,
      });
      if (data.session) {
        navigate('/profile', { replace: true });
      } else {
        setSuccessMessage('Account created. Check your email to confirm your account before signing in.');
      }
    } catch (err) {
      setFormError(err?.message || 'Unable to create account.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="auth-card" aria-labelledby="signup-heading">
      <h1 id="signup-heading" className="auth-card__title">Create account</h1>
      <p className="auth-card__subtitle">Register with your work email via Supabase Auth.</p>

      {!isConfigured && (
        <div className="alert alert--warning" role="alert">
          Supabase Auth environment variables are not configured yet in <code>frontend/.env</code>.
        </div>
      )}
      {formError && <div className="alert alert--error" role="alert">{formError}</div>}
      {successMessage && <div className="alert alert--success" role="status">{successMessage}</div>}

      <form onSubmit={handleSubmit} className="auth-form" noValidate>
        <div className="form-field">
          <label htmlFor="signup-name">Full name</label>
          <input
            id="signup-name"
            type="text"
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
          />
          {fieldErrors.fullName && <span className="field-error">{fieldErrors.fullName}</span>}
        </div>

        <div className="form-field">
          <label htmlFor="signup-email">Work email</label>
          <input
            id="signup-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
        </div>

        <div className="form-field">
          <label htmlFor="signup-password">Password</label>
          <input
            id="signup-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          {fieldErrors.password && <span className="field-error">{fieldErrors.password}</span>}
        </div>

        <button type="submit" className="btn btn--primary" disabled={submitting}>
          {submitting ? 'Creating account...' : 'Sign up'}
        </button>
      </form>

      <div className="auth-card__links">
        <Link to="/login">Already have an account? Sign in</Link>
      </div>
    </section>
  );
}
