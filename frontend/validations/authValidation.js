export function validateEmail(email) {
  const trimmed = (email || '').trim();
  if (!trimmed) return 'Email is required.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return 'Enter a valid email address.';
  }
  return null;
}

export function validatePassword(password, { minLength = 8 } = {}) {
  if (!password) return 'Password is required.';
  if (password.length < minLength) {
    return `Password must be at least ${minLength} characters.`;
  }
  return null;
}

export function validateLoginForm({ email, password }) {
  const errors = {};
  const emailErr = validateEmail(email);
  if (emailErr) errors.email = emailErr;
  if (!password) errors.password = 'Password is required.';
  return errors;
}

export function validateSignupForm({ fullName, email, password }) {
  const errors = {};
  if (!(fullName || '').trim()) errors.fullName = 'Full name is required.';
  const emailErr = validateEmail(email);
  if (emailErr) errors.email = emailErr;
  const passwordErr = validatePassword(password, { minLength: 8 });
  if (passwordErr) errors.password = passwordErr;
  return errors;
}
