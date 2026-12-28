import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { ROLES } from '../../src/config/permissions.js';

const TENANT_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const TENANT_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const OFFICE_BLR = 'a1000000-0000-0000-0000-000000000001';
const OFFICE_LDN = 'a1000000-0000-0000-0000-000000000002';
const OFFICE_NYC_B = 'b1000000-0000-0000-0000-000000000001';

function createInMemorySupabase() {
  const store = {
    offices: [
      {
        id: OFFICE_BLR,
        tenant_id: TENANT_A,
        code: 'BLR',
        name: 'Bengaluru Office',
        city: 'Bengaluru',
        country: 'India',
        timezone: 'Asia/Kolkata',
        is_active: true,
        created_at: '2026-12-25T00:00:00Z',
        updated_at: '2026-12-25T00:00:00Z',
      },
      {
        id: OFFICE_LDN,
        tenant_id: TENANT_A,
        code: 'LDN',
        name: 'London Office',
        city: 'London',
        country: 'United Kingdom',
        timezone: 'Europe/London',
        is_active: true,
        created_at: '2026-12-25T00:00:00Z',
        updated_at: '2026-12-25T00:00:00Z',
      },
      {
        id: OFFICE_NYC_B,
        tenant_id: TENANT_B,
        code: 'NYC',
        name: 'Beta NYC Office',
        city: 'New York',
        country: 'USA',
        timezone: 'America/New_York',
        is_active: true,
        created_at: '2026-12-25T00:00:00Z',
        updated_at: '2026-12-25T00:00:00Z',
      },
    ],
    resources: [
      {
        id: 'a4000000-0000-0000-0000-000000000001',
        tenant_id: TENANT_A,
        office_id: OFFICE_BLR,
        type: 'ROOM',
        code: 'RM-BLR-1',
        name: 'Cauvery Room',
        description: 'Main conference room',
        capacity: 10,
        location: 'Floor 2',
        category: 'Meeting Room',
        is_restricted: false,
        cleanup_minutes: 15,
        attributes: { projector: true },
        is_active: true,
        created_at: '2026-12-25T00:00:00Z',
        updated_at: '2026-12-25T00:00:00Z',
      },
    ],
  };

  function makeBuilder(table) {
    let op = 'select';
    let payload = null;
    const filters = [];
    let orderCol = null;
    let ascending = true;

    const applyFilters = () =>
      store[table].filter((row) => filters.every(([c, v]) => row[c] === v));

    const exec = () => {
      if (op === 'select') {
        const rows = applyFilters().map((r) => ({ ...r }));
        if (orderCol) {
          rows.sort((a, b) =>
            String(a[orderCol]).localeCompare(String(b[orderCol])) * (ascending ? 1 : -1)
          );
        }
        return { data: rows, error: null };
      }
      if (op === 'insert') {
        if (table === 'offices') {
          const dup = store.offices.some(
            (o) => o.tenant_id === payload.tenant_id && o.code === payload.code
          );
          if (dup) return { data: null, error: { code: '23505', message: 'duplicate' } };
        }
        if (table === 'resources') {
          const dup = store.resources.some(
            (r) =>
              r.tenant_id === payload.tenant_id &&
              r.office_id === payload.office_id &&
              r.code === payload.code
          );
          if (dup) return { data: null, error: { code: '23505', message: 'duplicate' } };
        }
        const now = new Date().toISOString();
        const row = { id: crypto.randomUUID(), ...payload, created_at: now, updated_at: now };
        store[table].push(row);
        return { data: [{ ...row }], error: null };
      }
      if (op === 'update') {
        const matches = applyFilters();
        const updated = [];
        for (const row of matches) {
          Object.assign(row, payload, { updated_at: new Date().toISOString() });
          updated.push({ ...row });
        }
        return { data: updated, error: null };
      }
      return { data: [], error: null };
    };

    const builder = {
      select() {
        return builder;
      },
      insert(data) {
        op = 'insert';
        payload = data;
        return builder;
      },
      update(data) {
        op = 'update';
        payload = data;
        return builder;
      },
      eq(col, val) {
        filters.push([col, val]);
        return builder;
      },
      order(col, opts = {}) {
        orderCol = col;
        ascending = opts.ascending !== false;
        return builder;
      },
      async single() {
        const { data, error } = exec();
        if (error) return { data: null, error };
        return { data: data[0] || null, error: null };
      },
      async maybeSingle() {
        const { data, error } = exec();
        if (error) return { data: null, error };
        return { data: data[0] || null, error: null };
      },
      then(resolve) {
        return resolve(exec());
      },
    };
    return builder;
  }

  return { store, client: { from: makeBuilder } };
}

function buildApp(role, { tenantId = TENANT_A, assignedOfficeIds = [OFFICE_BLR] } = {}) {
  const db = createInMemorySupabase();
  const app = createApp({
    authMiddleware: {
      verifyToken: async () => ({ id: 'user-1', email: 'user@example.com' }),
      buildUserClient: () => db.client,
    },
    tenantMiddleware: {
      resolveContext: async () => ({
        user: { id: 'user-1', email: 'user@example.com', fullName: 'Test' },
        activeTenant: {
          tenantId,
          membershipId: 'mem-1',
          role,
          status: 'ACTIVE',
          assignedOfficeIds,
          assignedTeamIds: [],
          leadTeamIds: [],
        },
        memberships: [],
      }),
    },
  });
  return { app, store: db.store };
}

test('GET /api/v1/offices lists only tenant offices and hides cross-tenant office', async () => {
  const { app } = buildApp(ROLES.MEMBER);

  const list = await request(app)
    .get('/api/v1/offices')
    .set('Authorization', 'Bearer tok')
    .expect(200);

  assert.equal(list.body.data.length, 2);
  assert.ok(list.body.data.every((o) => o.tenantId === TENANT_A));

  await request(app)
    .get(`/api/v1/offices/${OFFICE_NYC_B}`)
    .set('Authorization', 'Bearer tok')
    .expect(404);
});

test('POST /api/v1/offices allowed only for ADMIN; duplicate code returns 409', async () => {
  const { app: memberApp } = buildApp(ROLES.MEMBER);
  await request(memberApp)
    .post('/api/v1/offices')
    .set('Authorization', 'Bearer tok')
    .send({ code: 'NYC', name: 'New York', city: 'New York', country: 'USA', timezone: 'America/New_York' })
    .expect(403);

  const { app: adminApp } = buildApp(ROLES.ADMIN);
  const created = await request(adminApp)
    .post('/api/v1/offices')
    .set('Authorization', 'Bearer tok')
    .send({ code: 'NYC', name: 'New York Office', city: 'New York', country: 'USA', timezone: 'America/New_York' })
    .expect(201);

  assert.equal(created.body.data.code, 'NYC');

  const dup = await request(adminApp)
    .post('/api/v1/offices')
    .set('Authorization', 'Bearer tok')
    .send({ code: 'NYC', name: 'Duplicate NYC', city: 'New York', country: 'USA', timezone: 'America/New_York' })
    .expect(409);

  assert.equal(dup.body.error.code, 'DUPLICATE_OFFICE_CODE');
});

test('SITE_MANAGER can PATCH assigned office only, blocked on unassigned office', async () => {
  const { app } = buildApp(ROLES.SITE_MANAGER, { assignedOfficeIds: [OFFICE_BLR] });

  const ok = await request(app)
    .patch(`/api/v1/offices/${OFFICE_BLR}`)
    .set('Authorization', 'Bearer tok')
    .send({ name: 'Bengaluru Tech Hub' })
    .expect(200);
  assert.equal(ok.body.data.name, 'Bengaluru Tech Hub');

  const denied = await request(app)
    .patch(`/api/v1/offices/${OFFICE_LDN}`)
    .set('Authorization', 'Bearer tok')
    .send({ name: 'Should Fail' })
    .expect(403);
  assert.equal(denied.body.error.code, 'OFFICE_SCOPE_DENIED');
});

test('Resource CRUD supports metadata, filters, soft status deactivation, and rejects hard DELETE', async () => {
  const { app } = buildApp(ROLES.SITE_MANAGER, { assignedOfficeIds: [OFFICE_BLR] });

  const created = await request(app)
    .post('/api/v1/resources')
    .set('Authorization', 'Bearer tok')
    .send({
      officeId: OFFICE_BLR,
      type: 'EQUIPMENT',
      code: 'CAM-PRO-1',
      name: 'Cinema Camera Pro',
      capacity: null,
      location: 'AV Closet',
      category: 'Camera',
      isRestricted: true,
      cleanupMinutes: 30,
      attributes: { resolution: '6K', mount: 'RF' },
    })
    .expect(201);

  assert.equal(created.body.data.requiresApproval, true);
  assert.equal(created.body.data.category, 'Camera');
  assert.equal(created.body.data.attributes.resolution, '6K');

  // Block creation in unassigned office
  await request(app)
    .post('/api/v1/resources')
    .set('Authorization', 'Bearer tok')
    .send({
      officeId: OFFICE_LDN,
      type: 'ROOM',
      code: 'RM-LDN-9',
      name: 'Unauthorized Room',
    })
    .expect(403);

  // Filter by category and restricted flag
  const filtered = await request(app)
    .get('/api/v1/resources?category=Camera&isRestricted=true')
    .set('Authorization', 'Bearer tok')
    .expect(200);
  assert.equal(filtered.body.data.length, 1);
  assert.equal(filtered.body.data[0].code, 'CAM-PRO-1');

  // Update metadata
  const updated = await request(app)
    .patch(`/api/v1/resources/${created.body.data.id}`)
    .set('Authorization', 'Bearer tok')
    .send({ location: 'Media Vault', attributes: { resolution: '8K' } })
    .expect(200);
  assert.equal(updated.body.data.location, 'Media Vault');
  assert.equal(updated.body.data.attributes.resolution, '8K');

  // Soft deactivate (preserves booking history)
  const deactivated = await request(app)
    .patch(`/api/v1/resources/${created.body.data.id}/status`)
    .set('Authorization', 'Bearer tok')
    .send({ isActive: false })
    .expect(200);
  assert.equal(deactivated.body.data.isActive, false);

  // Hard DELETE is not exposed
  await request(app)
    .delete(`/api/v1/resources/${created.body.data.id}`)
    .set('Authorization', 'Bearer tok')
    .expect(404);
});

test('AUDITOR has read-only access to offices and resources', async () => {
  const { app } = buildApp(ROLES.AUDITOR);

  await request(app).get('/api/v1/offices').set('Authorization', 'Bearer tok').expect(200);
  await request(app).get('/api/v1/resources').set('Authorization', 'Bearer tok').expect(200);

  const denied = await request(app)
    .post('/api/v1/resources')
    .set('Authorization', 'Bearer tok')
    .send({
      officeId: OFFICE_BLR,
      type: 'ROOM',
      code: 'RM-AUD-1',
      name: 'Denied Room',
    })
    .expect(403);
  assert.equal(denied.body.error.code, 'AUDITOR_READ_ONLY');
});
