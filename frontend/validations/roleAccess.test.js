import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canRoleAccessRoute,
  formatExpiryCountdown,
} from '../utils/roleUtils.js';

test('All five roles obey route access restrictions', () => {
  // MEMBER
  assert.equal(canRoleAccessRoute('MEMBER', '/dashboard'), true);
  assert.equal(canRoleAccessRoute('MEMBER', '/book'), true);
  assert.equal(canRoleAccessRoute('MEMBER', '/bookings/me'), true);
  assert.equal(canRoleAccessRoute('MEMBER', '/bookings/team'), false);
  assert.equal(canRoleAccessRoute('MEMBER', '/approvals'), false);
  assert.equal(canRoleAccessRoute('MEMBER', '/users'), false);
  assert.equal(canRoleAccessRoute('MEMBER', '/audit-logs'), false);

  // TEAM_LEAD
  assert.equal(canRoleAccessRoute('TEAM_LEAD', '/bookings/team'), true);
  assert.equal(canRoleAccessRoute('TEAM_LEAD', '/approvals'), false);
  assert.equal(canRoleAccessRoute('TEAM_LEAD', '/users'), false);

  // SITE_MANAGER
  assert.equal(canRoleAccessRoute('SITE_MANAGER', '/approvals'), true);
  assert.equal(canRoleAccessRoute('SITE_MANAGER', '/book'), true);
  assert.equal(canRoleAccessRoute('SITE_MANAGER', '/users'), false);
  assert.equal(canRoleAccessRoute('SITE_MANAGER', '/audit-logs'), false);

  // ADMIN
  assert.equal(canRoleAccessRoute('ADMIN', '/users'), true);
  assert.equal(canRoleAccessRoute('ADMIN', '/audit-logs'), true);
  assert.equal(canRoleAccessRoute('ADMIN', '/offices'), true);
  assert.equal(canRoleAccessRoute('ADMIN', '/book'), false);

  // AUDITOR (read-only routes only)
  assert.equal(canRoleAccessRoute('AUDITOR', '/audit-logs'), true);
  assert.equal(canRoleAccessRoute('AUDITOR', '/approvals'), true);
  assert.equal(canRoleAccessRoute('AUDITOR', '/users'), true);
  assert.equal(canRoleAccessRoute('AUDITOR', '/book'), false);
  assert.equal(canRoleAccessRoute('AUDITOR', '/bookings/me'), false);
});

test('formatExpiryCountdown displays hours/minutes remaining and Expired', () => {
  const now = Date.parse('2027-01-10T10:00:00Z');
  assert.equal(
    formatExpiryCountdown('2027-01-10T12:30:00Z', now),
    '2h 30m remaining'
  );
  assert.equal(
    formatExpiryCountdown('2027-01-10T09:59:00Z', now),
    'Expired'
  );
});
