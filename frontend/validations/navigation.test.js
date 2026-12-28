import test from 'node:test';
import assert from 'node:assert/strict';
import { getVisibleNavItems } from '../contants/navigation.js';

test('getVisibleNavItems enforces role-based sidebar visibility', () => {
  const memberKeys = getVisibleNavItems('MEMBER').map((i) => i.key);
  assert.ok(memberKeys.includes('dashboard'));
  assert.ok(memberKeys.includes('book'));
  assert.ok(!memberKeys.includes('approvals'));
  assert.ok(!memberKeys.includes('users'));
  assert.ok(!memberKeys.includes('audit-logs'));
  assert.ok(!memberKeys.includes('team-bookings'));

  const leadKeys = getVisibleNavItems('TEAM_LEAD').map((i) => i.key);
  assert.ok(leadKeys.includes('team-bookings'));
  assert.ok(!leadKeys.includes('approvals'));

  const smKeys = getVisibleNavItems('SITE_MANAGER').map((i) => i.key);
  assert.ok(smKeys.includes('approvals'));
  assert.ok(!smKeys.includes('users'));

  const adminKeys = getVisibleNavItems('ADMIN').map((i) => i.key);
  assert.ok(adminKeys.includes('users'));
  assert.ok(adminKeys.includes('audit-logs'));
  assert.ok(!adminKeys.includes('book'));

  const auditorKeys = getVisibleNavItems('AUDITOR').map((i) => i.key);
  assert.ok(auditorKeys.includes('audit-logs'));
  assert.ok(auditorKeys.includes('approvals'));
  assert.ok(!auditorKeys.includes('book'));
});
