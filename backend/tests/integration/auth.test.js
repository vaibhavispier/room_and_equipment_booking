import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { resolveUserContext } from '../../src/services/tenantContextService.js';
import { AppError } from '../../src/utils/AppError.js';

const TENANT_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const TENANT_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const TENANT_OTHER = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const USER_1 = '10000000-0000-0000-0000-000000000001';
const OFFICE_BLR = 'a1000000-0000-0000-0000-000000000001';
const TEAM_ENG = 'a2000000-0000-0000-0000-000000000001';

/**
 * Minimal query-builder stub implementing the Supabase PostgREST interface
 * used by resolveUserContext() so tests exercise real resolution logic.
 */
function createFakeUserClient({ profile, memberships, offices = [], teams = [] }) {
  return {
    from(table) {
      const filters = {};
      const builder = {
        select() {
          return builder;
        },
        eq(col, val) {
          filters[col] = val;
          return builder;
        },
        async maybeSingle() {
          if (table === 'user_profiles') {
            return { data: profile || null, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve) {
          if (table === 'tenant_memberships') {
            const rows = memberships.filter(
              (m) => !filters.user_id || m.user_id === filters.user_id
            );
            return resolve({ data: rows, error: null });
          }
          if (table === 'membership_offices') {
            const rows = offices.filter(
              (o) =>
                (!filters.tenant_id || o.tenant_id === filters.tenant_id) &&
                (!filters.membership_id || o.membership_id === filters.membership_id)
            );
            return resolve({ data: rows, error: null });
          }
          if (table === 'membership_teams') {
            const rows = teams.filter(
              (t) =>
                (!filters.tenant_id || t.tenant_id === filters.tenant_id) &&
                (!filters.membership_id || t.membership_id === filters.membership_id)
            );
            return resolve({ data: rows, error: null });
          }
          return resolve({ data: [], error: null });
        },
      };
      return builder;
    },
  };
}

function buildTestApp({ tokenMap = {}, dbState, authServiceOverrides = {} }) {
  const verifyToken = async (token) => {
    const entry = tokenMap[token];
    if (!entry) {
      throw new AppError(401, 'INVALID_TOKEN', 'Invalid or unverifiable access token.');
    }
    if (entry.expired) {
      throw new AppError(401, 'TOKEN_EXPIRED', 'Access token has expired.');
    }
    return entry.user;
  };

  const buildUserClient = () => createFakeUserClient(dbState);

  return createApp({
    authMiddleware: { verifyToken, buildUserClient },
    tenantMiddleware: { resolveContext: resolveUserContext },
    authService: {
      signUp: async ({ email, fullName }) => ({
        user: { id: USER_1, email, fullName },
        session: { accessToken: 'tok-new', refreshToken: 'ref-new', expiresAt: 9999999999 },
      }),
      login: async ({ email }) => ({
        user: { id: USER_1, email, fullName: 'Test User' },
        session: { accessToken: 'tok-valid', refreshToken: 'ref-valid', expiresAt: 9999999999 },
      }),
      logout: async () => ({ loggedOut: true }),
      resetPassword: async () => ({
        message: 'If an account matches that email, a password reset link has been sent.',
      }),
      ...authServiceOverrides,
    },
  });
}

test('GET /api/v1/me rejects missing Authorization header with 401', async () => {
  const app = buildTestApp({ dbState: { memberships: [] } });
  const res = await request(app).get('/api/v1/me').expect(401);
  assert.equal(res.body.error.code, 'MISSING_TOKEN');
});

test('GET /api/v1/me rejects malformed Authorization header with 401', async () => {
  const app = buildTestApp({ dbState: { memberships: [] } });
  const res = await request(app)
    .get('/api/v1/me')
    .set('Authorization', 'Basic abc123')
    .expect(401);
  assert.equal(res.body.error.code, 'INVALID_AUTH_HEADER');
});

test('GET /api/v1/me rejects invalid token with 401', async () => {
  const app = buildTestApp({ tokenMap: {}, dbState: { memberships: [] } });
  const res = await request(app)
    .get('/api/v1/me')
    .set('Authorization', 'Bearer bad-token')
    .expect(401);
  assert.equal(res.body.error.code, 'INVALID_TOKEN');
});

test('GET /api/v1/me rejects expired token with 401', async () => {
  const app = buildTestApp({
    tokenMap: { 'expired-token': { expired: true } },
    dbState: { memberships: [] },
  });
  const res = await request(app)
    .get('/api/v1/me')
    .set('Authorization', 'Bearer expired-token')
    .expect(401);
  assert.equal(res.body.error.code, 'TOKEN_EXPIRED');
});

test('GET /api/v1/me resolves valid token, active tenant, offices, and teams', async () => {
  const app = buildTestApp({
    tokenMap: { 'valid-token': { user: { id: USER_1, email: 'a@example.com' } } },
    dbState: {
      profile: { id: USER_1, email: 'a@example.com', full_name: 'Alice Dev' },
      memberships: [
        {
          id: 'mem-a',
          tenant_id: TENANT_A,
          user_id: USER_1,
          role: 'SITE_MANAGER',
          status: 'ACTIVE',
          home_office_id: OFFICE_BLR,
          tenants: { id: TENANT_A, name: 'Alpha Corp', slug: 'alpha', is_active: true },
        },
      ],
      offices: [{ tenant_id: TENANT_A, membership_id: 'mem-a', office_id: OFFICE_BLR, is_primary: true }],
      teams: [{ tenant_id: TENANT_A, membership_id: 'mem-a', team_id: TEAM_ENG, is_lead: true }],
    },
  });

  const res = await request(app)
    .get('/api/v1/me')
    .set('Authorization', 'Bearer valid-token')
    .expect(200);

  assert.equal(res.body.data.user.fullName, 'Alice Dev');
  assert.equal(res.body.data.activeTenant.tenantId, TENANT_A);
  assert.equal(res.body.data.activeTenant.role, 'SITE_MANAGER');
  assert.deepEqual(res.body.data.activeTenant.assignedOfficeIds, [OFFICE_BLR]);
  assert.deepEqual(res.body.data.activeTenant.leadTeamIds, [TEAM_ENG]);
});

test('GET /api/v1/me supports multiple active tenants and blocks unauthorized tenant hint', async () => {
  const app = buildTestApp({
    tokenMap: { 'valid-token': { user: { id: USER_1, email: 'a@example.com' } } },
    dbState: {
      profile: { id: USER_1, email: 'a@example.com', full_name: 'Alice Multi' },
      memberships: [
        {
          id: 'mem-a',
          tenant_id: TENANT_A,
          user_id: USER_1,
          role: 'MEMBER',
          status: 'ACTIVE',
          home_office_id: OFFICE_BLR,
          tenants: { id: TENANT_A, name: 'Alpha Corp', slug: 'alpha', is_active: true },
        },
        {
          id: 'mem-b',
          tenant_id: TENANT_B,
          user_id: USER_1,
          role: 'ADMIN',
          status: 'ACTIVE',
          home_office_id: null,
          tenants: { id: TENANT_B, name: 'Beta Corp', slug: 'beta', is_active: true },
        },
      ],
    },
  });

  const resB = await request(app)
    .get('/api/v1/me')
    .set('Authorization', 'Bearer valid-token')
    .set('X-Tenant-Id', TENANT_B)
    .expect(200);

  assert.equal(resB.body.data.activeTenant.tenantId, TENANT_B);
  assert.equal(resB.body.data.activeTenant.role, 'ADMIN');
  assert.equal(resB.body.data.memberships.length, 2);

  const resDenied = await request(app)
    .get('/api/v1/me')
    .set('Authorization', 'Bearer valid-token')
    .set('X-Tenant-Id', TENANT_OTHER)
    .expect(403);

  assert.equal(resDenied.body.error.code, 'TENANT_ACCESS_DENIED');
});

test('GET /api/v1/me rejects suspended membership with 403 MEMBERSHIP_SUSPENDED', async () => {
  const app = buildTestApp({
    tokenMap: { 'valid-token': { user: { id: USER_1, email: 's@example.com' } } },
    dbState: {
      profile: { id: USER_1, email: 's@example.com', full_name: 'Suspended User' },
      memberships: [
        {
          id: 'mem-s',
          tenant_id: TENANT_A,
          user_id: USER_1,
          role: 'MEMBER',
          status: 'SUSPENDED',
          home_office_id: null,
          tenants: { id: TENANT_A, name: 'Alpha Corp', slug: 'alpha', is_active: true },
        },
      ],
    },
  });

  const res = await request(app)
    .get('/api/v1/me')
    .set('Authorization', 'Bearer valid-token')
    .expect(403);

  assert.equal(res.body.error.code, 'MEMBERSHIP_SUSPENDED');
});

test('Role change in database takes effect on the very next protected request', async () => {
  const dbState = {
    profile: { id: USER_1, email: 'r@example.com', full_name: 'Role Shift User' },
    memberships: [
      {
        id: 'mem-r',
        tenant_id: TENANT_A,
        user_id: USER_1,
        role: 'ADMIN',
        status: 'ACTIVE',
        home_office_id: OFFICE_BLR,
        tenants: { id: TENANT_A, name: 'Alpha Corp', slug: 'alpha', is_active: true },
      },
    ],
  };

  const app = buildTestApp({
    tokenMap: { 'same-jwt': { user: { id: USER_1, email: 'r@example.com' } } },
    dbState,
  });

  const first = await request(app)
    .get('/api/v1/me')
    .set('Authorization', 'Bearer same-jwt')
    .expect(200);
  assert.equal(first.body.data.activeTenant.role, 'ADMIN');

  // Simulate DB role change while the SAME JWT is still valid
  dbState.memberships[0].role = 'MEMBER';

  const second = await request(app)
    .get('/api/v1/me')
    .set('Authorization', 'Bearer same-jwt')
    .expect(200);
  assert.equal(second.body.data.activeTenant.role, 'MEMBER');
});

test('Auth endpoints validate payloads and handle signup, login, reset, and logout', async () => {
  const app = buildTestApp({
    tokenMap: { 'valid-token': { user: { id: USER_1, email: 'u@example.com' } } },
    dbState: { memberships: [] },
  });

  await request(app)
    .post('/api/v1/auth/signup')
    .send({ email: 'not-an-email', password: 'short', fullName: '' })
    .expect(400);

  const signup = await request(app)
    .post('/api/v1/auth/signup')
    .send({ email: 'u@example.com', password: 'StrongPassword123!', fullName: 'User One' })
    .expect(201);
  assert.equal(signup.body.data.user.email, 'u@example.com');

  const login = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'u@example.com', password: 'StrongPassword123!' })
    .expect(200);
  assert.equal(login.body.data.session.accessToken, 'tok-valid');

  const reset = await request(app)
    .post('/api/v1/auth/password-reset')
    .send({ email: 'u@example.com' })
    .expect(200);
  assert.ok(reset.body.data.message);

  await request(app).post('/api/v1/auth/logout').expect(401);

  const logout = await request(app)
    .post('/api/v1/auth/logout')
    .set('Authorization', 'Bearer valid-token')
    .expect(200);
  assert.equal(logout.body.data.loggedOut, true);
});
