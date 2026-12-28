import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateEmail,
  validateLoginForm,
  validatePassword,
  validateSignupForm,
} from './authValidation.js';

test('validateEmail validates required and format rules', () => {
  assert.ok(validateEmail(''));
  assert.ok(validateEmail('invalid-email'));
  assert.equal(validateEmail('alice@company.com'), null);
});

test('validatePassword enforces minimum length', () => {
  assert.ok(validatePassword(''));
  assert.ok(validatePassword('short'));
  assert.equal(validatePassword('StrongPass123!'), null);
});

test('validateLoginForm and validateSignupForm return expected field errors', () => {
  const badLogin = validateLoginForm({ email: 'bad', password: '' });
  assert.ok(badLogin.email);
  assert.ok(badLogin.password);
  assert.deepEqual(
    validateLoginForm({ email: 'user@example.com', password: 'secret' }),
    {}
  );

  const badSignup = validateSignupForm({ fullName: ' ', email: 'bad', password: '123' });
  assert.ok(badSignup.fullName);
  assert.ok(badSignup.email);
  assert.ok(badSignup.password);
  assert.deepEqual(
    validateSignupForm({
      fullName: 'Alice Dev',
      email: 'alice@example.com',
      password: 'StrongPassword123!',
    }),
    {}
  );
});
