import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.js';
import { validateEmail } from '../../validations/authValidation.js';

export default function ForgotPasswordPage() {
  const { resetPassword } = useAuth();
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [formError, setFormError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    const err = validateEmail(email);
    setFieldError(err || '');
    setFormError('');
    if (err) return;

    setSubmitting(true);
    try {
      await resetPassword({
        email: email.trim(),
        redirectTo: `${window.location.origin}/login`,
      });
      setSubmitted(true);
    } catch (e) {
      setFormError(e?.message || 'Unable to request password reset.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="auth-card" aria-labelledby="reset-heading">
      <h1 id="reset-heading" className="auth-card__title">Reset password</h1>
      <p className="auth-card__subtitle">Enter your email to receive a password reset link.</p>

      {formError && <div className="alert alert--error" role="alert">{formError}</div>}
      {submitted ? (
        <div className="alert alert--success" role="status">
          If an account exists for that email, a password reset link has been sent.
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="auth-form" noValidate>
          <div className="form-field">
            <label htmlFor="reset-email">Email</label>
            <input
              id="reset-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            {fieldError && <span className="field-error">{fieldError}</span>}
          </div>

          <button type="submit" className="btn btn--primary" disabled={submitting}>
            {submitting ? 'Sending link...' : 'Send reset link'}
          </button>
        </form>
      )}

      <div className="auth-card__links">
        <Link to="/login">Back to sign in</Link>
      </div>
    </section>
  );
}
