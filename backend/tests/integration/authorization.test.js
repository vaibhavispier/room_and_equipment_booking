import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { hasPermission, PERMISSIONS, ROLES } from '../../src/config/permissions.js';
import {
  requireOfficeScope,
  requirePermission,
  requireRoles,
  requireTeamScope,
  requireTenantScope,
  requireWriteAccess,
} from '../../src/middleware/authorize.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { requestIdMiddleware } from '../../src/middleware/requestId.js';

const TENANT_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const TENANT_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const OFFICE_BLR = 'a1000000-0000-0000-0000-000000000001';
const OFFICE_LDN = 'a1000000-0000-0000-0000-000000000002';
const TEAM_ENG = 'a2000000-0000-0000-0000-000000000001';
const TEAM_OPS = 'a2000000-0000-0000-0000-000000000002';

/**
 * Builds an isolated Express test app where a mutable context provider
 * simulates live DB-backed tenantContext lookup on every protected request.
 */
function createAuthzTestApp(getLiveContext) {
  const app = express();
  app.use(requestIdMiddleware);
  app.use(express.json());
  app.use((req, _res, next) => {
    req.tenantContext = getLiveContext();
    next();
  });

  app.post(
    '/approvals/:officeId/decide',
    requireWriteAccess(),
    requireRoles(ROLES.SITE_MANAGER),
    requirePermission(PERMISSIONS.APPROVALS_DECIDE_ASSIGNED),
    requireOfficeScope((req) => req.params.officeId),
    (_req, res) => res.status(200).json({ ok: true })
  );

  app.post(
    '/admin/users',
    requireWriteAccess(),
    requireRoles(ROLES.ADMIN),
    requirePermission(PERMISSIONS.USERS_MANAGE),
    (_req, res) => res.status(200).json({ ok: true })
  );

  app.get(
    '/teams/:teamId',
    requireTeamScope((req) => req.params.teamId, {
      requireLead: true,
      allowRoles: [ROLES.ADMIN, ROLES.AUDITOR],
    }),
    (_req, res) => res.status(200).json({ ok: true })
  );

  app.get(
    '/tenants/:tenantId/resources',
    requireTenantScope((req) => req.params.tenantId),
    requirePermission(PERMISSIONS.RESOURCES_READ),
    (_req, res) => res.status(200).json({ ok: true })
  );

  app.post(
    '/bookings',
    requireWriteAccess(),
    requirePermission(PERMISSIONS.BOOKINGS_CREATE),
    (_req, res) => res.status(201).json({ ok: true })
  );

  app.get(
    '/audit-logs',
    requirePermission(PERMISSIONS.AUDIT_READ),
    (_req, res) => res.status(200).json({ ok: true })
  );

  app.use(errorHandler);
  return app;
}

test('Permission matrix enforces ADMIN != SITE_MANAGER and AUDITOR read-only', () => {
  assert.equal(hasPermission(ROLES.SITE_MANAGER, PERMISSIONS.APPROVALS_DECIDE_ASSIGNED), true);
  assert.equal(hasPermission(ROLES.ADMIN, PERMISSIONS.APPROVALS_DECIDE_ASSIGNED), false);
  assert.equal(hasPermission(ROLES.ADMIN, PERMISSIONS.USERS_MANAGE), true);
  assert.equal(hasPermission(ROLES.AUDITOR, PERMISSIONS.AUDIT_READ), true);
  assert.equal(hasPermission(ROLES.AUDITOR, PERMISSIONS.BOOKINGS_CREATE), false);
  assert.equal(hasPermission(ROLES.MEMBER, PERMISSIONS.AUDIT_READ), false);
  assert.equal(hasPermission(ROLES.TEAM_LEAD, PERMISSIONS.TEAMS_READ_ASSIGNED), true);
});

test('ADMIN cannot automatically act as SITE_MANAGER on approval endpoint', async () => {
  const app = createAuthzTestApp(() => ({
    tenantId: TENANT_A,
    role: ROLES.ADMIN,
    status: 'ACTIVE',
    assignedOfficeIds: [OFFICE_BLR],
    assignedTeamIds: [],
    leadTeamIds: [],
  }));

  const res = await request(app).post(`/approvals/${OFFICE_BLR}/decide`).expect(403);
  assert.equal(res.body.error.code, 'ROLE_FORBIDDEN');

  await request(app).post('/admin/users').expect(200);
});

test('SITE_MANAGER can decide approvals for assigned office only', async () => {
  const app = createAuthzTestApp(() => ({
    tenantId: TENANT_A,
    role: ROLES.SITE_MANAGER,
    status: 'ACTIVE',
    assignedOfficeIds: [OFFICE_BLR],
    assignedTeamIds: [],
    leadTeamIds: [],
  }));

  await request(app).post(`/approvals/${OFFICE_BLR}/decide`).expect(200);

  const denied = await request(app).post(`/approvals/${OFFICE_LDN}/decide`).expect(403);
  assert.equal(denied.body.error.code, 'OFFICE_SCOPE_DENIED');
});

test('AUDITOR is strictly read-only and blocked on write routes', async () => {
  const app = createAuthzTestApp(() => ({
    tenantId: TENANT_A,
    role: ROLES.AUDITOR,
    status: 'ACTIVE',
    assignedOfficeIds: [],
    assignedTeamIds: [],
    leadTeamIds: [],
  }));

  await request(app).get('/audit-logs').expect(200);
  await request(app).get(`/tenants/${TENANT_A}/resources`).expect(200);

  const writeRes = await request(app).post('/bookings').send({}).expect(403);
  assert.equal(writeRes.body.error.code, 'AUDITOR_READ_ONLY');
});

test('TEAM_LEAD accesses only assigned lead team', async () => {
  const app = createAuthzTestApp(() => ({
    tenantId: TENANT_A,
    role: ROLES.TEAM_LEAD,
    status: 'ACTIVE',
    assignedOfficeIds: [],
    assignedTeamIds: [TEAM_ENG],
    leadTeamIds: [TEAM_ENG],
  }));

  await request(app).get(`/teams/${TEAM_ENG}`).expect(200);

  const denied = await request(app).get(`/teams/${TEAM_OPS}`).expect(403);
  assert.equal(denied.body.error.code, 'TEAM_SCOPE_DENIED');
});

test('No role may access another tenant', async () => {
  for (const role of Object.values(ROLES)) {
    const app = createAuthzTestApp(() => ({
      tenantId: TENANT_A,
      role,
      status: 'ACTIVE',
      assignedOfficeIds: [OFFICE_BLR],
      assignedTeamIds: [TEAM_ENG],
      leadTeamIds: [TEAM_ENG],
    }));

    const res = await request(app).get(`/tenants/${TENANT_B}/resources`).expect(403);
    assert.equal(res.body.error.code, 'TENANT_SCOPE_DENIED', `Role ${role} bypassed tenant scope`);
  }
});

test('Role change takes effect immediately on the next protected request', async () => {
  let liveContext = {
    tenantId: TENANT_A,
    role: ROLES.SITE_MANAGER,
    status: 'ACTIVE',
    assignedOfficeIds: [OFFICE_BLR],
    assignedTeamIds: [],
    leadTeamIds: [],
  };

  const app = createAuthzTestApp(() => liveContext);

  await request(app).post(`/approvals/${OFFICE_BLR}/decide`).expect(200);

  // Demote SITE_MANAGER -> MEMBER in DB
  liveContext = { ...liveContext, role: ROLES.MEMBER };

  const res = await request(app).post(`/approvals/${OFFICE_BLR}/decide`).expect(403);
  assert.equal(res.body.error.code, 'ROLE_FORBIDDEN');

  // Change MEMBER -> AUDITOR in DB
  liveContext = { ...liveContext, role: ROLES.AUDITOR };

  const writeDenied = await request(app).post('/bookings').send({}).expect(403);
  assert.equal(writeDenied.body.error.code, 'AUDITOR_READ_ONLY');
  await request(app).get('/audit-logs').expect(200);
});
