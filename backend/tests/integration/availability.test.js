import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { ROLES } from '../../src/config/permissions.js';

const TENANT_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const TENANT_B = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const OFFICE_LDN = 'a1000000-0000-0000-0000-000000000002';
const RESOURCE_LDN = 'a4000000-0000-0000-0000-000000000001';
const RESOURCE_OTHER_TENANT = 'b4000000-0000-0000-0000-000000000001';
const CALLER_ID = '10000000-0000-0000-0000-000000000001';
const OTHER_USER_ID = '10000000-0000-0000-0000-000000000002';

function createFakeAvailabilityClient() {
  const store = {
    offices: [{ id: OFFICE_LDN, tenant_id: TENANT_A, city: 'London', timezone: 'Europe/London' }],
    resources: [
      {
        id: RESOURCE_LDN,
        tenant_id: TENANT_A,
        office_id: OFFICE_LDN,
        name: 'Thames Room',
        type: 'ROOM',
        cleanup_minutes: 15,
        is_active: true,
        is_restricted: false,
      },
      {
        id: RESOURCE_OTHER_TENANT,
        tenant_id: TENANT_B,
        office_id: 'b1000000-0000-0000-0000-000000000001',
        name: 'Secret Beta Room',
        type: 'ROOM',
        cleanup_minutes: 15,
        is_active: true,
        is_restricted: false,
      },
    ],
    bookings: [
      // Own confirmed booking
      {
        id: 'bk-own',
        tenant_id: TENANT_A,
        resource_id: RESOURCE_LDN,
        booked_by: CALLER_ID,
        title: 'My Private Standup',
        notes: 'Secret roadmap',
        start_at: '2027-07-01T09:00:00Z',
        end_at: '2027-07-01T10:00:00Z',
        cleanup_end_at: '2027-07-01T10:15:00Z',
        status: 'CONFIRMED',
      },
      // Other employee pending approval booking (must block & hide private fields)
      {
        id: 'bk-other-pending',
        tenant_id: TENANT_A,
        resource_id: RESOURCE_LDN,
        booked_by: OTHER_USER_ID,
        title: 'Confidential HR Interview',
        notes: 'Candidate X',
        start_at: '2027-07-01T11:00:00Z',
        end_at: '2027-07-01T12:00:00Z',
        cleanup_end_at: '2027-07-01T12:15:00Z',
        status: 'PENDING_APPROVAL',
      },
      // Excluded statuses: CANCELLED, REJECTED, EXPIRED
      {
        id: 'bk-cancelled',
        tenant_id: TENANT_A,
        resource_id: RESOURCE_LDN,
        booked_by: OTHER_USER_ID,
        title: 'Cancelled',
        start_at: '2027-07-01T13:00:00Z',
        end_at: '2027-07-01T14:00:00Z',
        cleanup_end_at: '2027-07-01T14:15:00Z',
        status: 'CANCELLED',
      },
      {
        id: 'bk-rejected',
        tenant_id: TENANT_A,
        resource_id: RESOURCE_LDN,
        booked_by: OTHER_USER_ID,
        title: 'Rejected',
        start_at: '2027-07-01T14:00:00Z',
        end_at: '2027-07-01T15:00:00Z',
        cleanup_end_at: '2027-07-01T15:15:00Z',
        status: 'REJECTED',
      },
      {
        id: 'bk-expired',
        tenant_id: TENANT_A,
        resource_id: RESOURCE_LDN,
        booked_by: OTHER_USER_ID,
        title: 'Expired',
        start_at: '2027-07-01T15:00:00Z',
        end_at: '2027-07-01T16:00:00Z',
        cleanup_end_at: '2027-07-01T16:15:00Z',
        status: 'EXPIRED',
      },
    ],
  };

  return {
    from(table) {
      const filters = [];
      let inFilter = null;
      const builder = {
        select() {
          return builder;
        },
        eq(col, val) {
          filters.push([col, val]);
          return builder;
        },
        in(col, vals) {
          inFilter = [col, vals];
          return builder;
        },
        lt() {
          return builder;
        },
        gt() {
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        async maybeSingle() {
          const rows = store[table].filter((r) =>
            filters.every(([c, v]) => r[c] === v)
          );
          return { data: rows[0] || null, error: null };
        },
        then(resolve) {
          let rows = store[table].filter((r) =>
            filters.every(([c, v]) => r[c] === v)
          );
          if (inFilter) {
            rows = rows.filter((r) => inFilter[1].includes(r[inFilter[0]]));
          }
          return resolve({ data: rows, error: null });
        },
      };
      return builder;
    },
  };
}

function buildApp() {
  return createApp({
    authMiddleware: {
      verifyToken: async () => ({ id: CALLER_ID, email: 'caller@example.com' }),
      buildUserClient: () => createFakeAvailabilityClient(),
    },
    tenantMiddleware: {
      resolveContext: async () => ({
        user: { id: CALLER_ID, email: 'caller@example.com', fullName: 'Caller' },
        activeTenant: {
          tenantId: TENANT_A,
          membershipId: 'mem-1',
          role: ROLES.MEMBER,
          status: 'ACTIVE',
          assignedOfficeIds: [],
          assignedTeamIds: [],
          leadTeamIds: [],
        },
        memberships: [],
      }),
    },
  });
}

test('GET /api/v1/resources/:id/availability returns occupied (incl. cleanup & pending), available gaps, BST local times, and hides private details', async () => {
  const app = buildApp();
  const res = await request(app)
    .get(
      `/api/v1/resources/${RESOURCE_LDN}/availability?from=2027-07-01T08:00:00Z&to=2027-07-01T14:00:00Z`
    )
    .set('Authorization', 'Bearer tok')
    .expect(200);

  const data = res.body.data;
  assert.equal(data.officeTimezone, 'Europe/London');
  assert.equal(data.occupied.length, 2);

  // Own booking exposes bookingId, local BST time (UTC+1 in July)
  const own = data.occupied[0];
  assert.equal(own.status, 'CONFIRMED');
  assert.equal(own.isOwnBooking, true);
  assert.equal(own.bookingId, 'bk-own');
  assert.equal(own.localStart, '2027-07-01T10:00:00');
  assert.equal(own.localCleanupEnd, '2027-07-01T11:15:00');

  // Other employee's pending booking MUST hide title, notes, booked_by, bookingId
  const other = data.occupied[1];
  assert.equal(other.status, 'PENDING_APPROVAL');
  assert.equal(other.isOwnBooking, false);
  assert.equal(other.bookingId, undefined);
  assert.equal(other.title, undefined);
  assert.equal(other.notes, undefined);
  assert.equal(other.bookedBy, undefined);

  // Available gaps reflect 15-minute cleanup buffers & excluded statuses
  assert.equal(data.available.length, 3);
  assert.equal(data.available[0].startAt, '2027-07-01T08:00:00.000Z');
  assert.equal(data.available[0].endAt, '2027-07-01T09:00:00.000Z');
  assert.equal(data.available[1].startAt, '2027-07-01T10:15:00.000Z');
  assert.equal(data.available[1].endAt, '2027-07-01T11:00:00.000Z');
  assert.equal(data.available[2].startAt, '2027-07-01T12:15:00.000Z');
  assert.equal(data.available[2].endAt, '2027-07-01T14:00:00.000Z');
});

test('GET /api/v1/resources/:id/availability validates date bounds and blocks cross-tenant access', async () => {
  const app = buildApp();

  // to <= from
  await request(app)
    .get(
      `/api/v1/resources/${RESOURCE_LDN}/availability?from=2027-07-01T12:00:00Z&to=2027-07-01T10:00:00Z`
    )
    .set('Authorization', 'Bearer tok')
    .expect(400);

  // > 31 days
  await request(app)
    .get(
      `/api/v1/resources/${RESOURCE_LDN}/availability?from=2027-07-01T00:00:00Z&to=2027-08-15T00:00:00Z`
    )
    .set('Authorization', 'Bearer tok')
    .expect(400);

  // Cross-tenant resource returns 404
  await request(app)
    .get(
      `/api/v1/resources/${RESOURCE_OTHER_TENANT}/availability?from=2027-07-01T08:00:00Z&to=2027-07-01T14:00:00Z`
    )
    .set('Authorization', 'Bearer tok')
    .expect(404);
});
