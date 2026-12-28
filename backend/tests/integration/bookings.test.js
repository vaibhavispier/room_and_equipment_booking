import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { ROLES } from '../../src/config/permissions.js';

const TENANT_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const OFFICE_BLR = 'a1000000-0000-0000-0000-000000000001';
const RESOURCE_RM = 'a4000000-0000-0000-0000-000000000001';
const RESOURCE_RESTRICTED = 'a4000000-0000-0000-0000-000000000002';
const USER_1 = '10000000-0000-0000-0000-000000000001';
const USER_2 = '10000000-0000-0000-0000-000000000002';

function createFakeBookingClient({ userId = USER_1 } = {}) {
  const store = { bookings: [] };
  let lastRpcArgs = null;

  const client = {
    async rpc(fnName, args) {
      lastRpcArgs = { fnName, args };

      if (fnName === 'create_booking_tx') {
        // Idempotency replay
        if (args.p_idempotency_key) {
          const existing = store.bookings.find(
            (b) =>
              b.tenant_id === args.p_tenant_id &&
              b.booked_by === userId &&
              b.idempotency_key === args.p_idempotency_key
          );
          if (existing) {
            return { data: { ...existing }, error: null };
          }
        }

        const startMs = Date.parse(args.p_start_at);
        const endMs = Date.parse(args.p_end_at);
        const cleanupEndMs = endMs + 15 * 60 * 1000;

        // Simulate 10h weekly quota check (excludes cleanup)
        const durationHours = (endMs - startMs) / 3600000;
        if (durationHours > 10) {
          return {
            data: null,
            error: {
              code: 'P0001',
              message: 'Weekly quota exceeded for week starting 2027-02-01 (limit: 10h)',
            },
          };
        }

        // Simulate PostgreSQL GiST exclusion constraint (23P01) including 15m cleanup
        const conflict = store.bookings.some(
          (b) =>
            b.resource_id === args.p_resource_id &&
            ['CONFIRMED', 'PENDING_APPROVAL'].includes(b.status) &&
            startMs < Date.parse(b.cleanup_end_at) &&
            cleanupEndMs > Date.parse(b.start_at)
        );
        if (conflict) {
          return { data: null, error: { code: '23P01', message: 'exclusion_violation' } };
        }

        const isRestricted = args.p_resource_id === RESOURCE_RESTRICTED;
        const now = new Date().toISOString();
        const row = {
          id: crypto.randomUUID(),
          tenant_id: args.p_tenant_id,
          office_id: OFFICE_BLR,
          resource_id: args.p_resource_id,
          series_id: null,
          booked_by: userId,
          title: args.p_title,
          notes: args.p_notes,
          start_at: new Date(startMs).toISOString(),
          end_at: new Date(endMs).toISOString(),
          cleanup_end_at: new Date(cleanupEndMs).toISOString(),
          status: isRestricted ? 'PENDING_APPROVAL' : 'CONFIRMED',
          idempotency_key: args.p_idempotency_key,
          cancelled_at: null,
          cancelled_by: null,
          cancellation_reason: null,
          created_at: now,
          updated_at: now,
        };
        store.bookings.push(row);
        return { data: { ...row }, error: null };
      }

      if (fnName === 'cancel_booking_tx') {
        const target = store.bookings.find(
          (b) => b.tenant_id === args.p_tenant_id && b.id === args.p_booking_id
        );
        if (!target) {
          return { data: null, error: { code: 'P0002', message: 'Booking not found' } };
        }
        if (target.booked_by !== userId) {
          return {
            data: null,
            error: { code: '42501', message: 'Not permitted to cancel another user booking' },
          };
        }
        if (target.status === 'CANCELLED') {
          return {
            data: null,
            error: { code: 'P0001', message: 'Invalid booking status transition: CANCELLED -> CANCELLED' },
          };
        }
        target.status = 'CANCELLED';
        target.cancelled_at = new Date().toISOString();
        target.cancelled_by = userId;
        target.cancellation_reason = args.p_reason;
        return { data: { ...target }, error: null };
      }

      return { data: null, error: { code: '42883', message: 'Unknown RPC' } };
    },

    from(table) {
      let op = 'select';
      let payload = null;
      const filters = [];

      const run = () => {
        const matches = store[table].filter((r) =>
          filters.every(([c, v]) => r[c] === v)
        );
        if (op === 'update') {
          for (const row of matches) Object.assign(row, payload);
        }
        return { data: matches.map((r) => ({ ...r })), error: null };
      };

      const builder = {
        select() {
          return builder;
        },
        update(data) {
          op = 'update';
          payload = data;
          return builder;
        },
        eq(c, v) {
          filters.push([c, v]);
          return builder;
        },
        gte() {
          return builder;
        },
        lte() {
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        async maybeSingle() {
          const { data } = run();
          return { data: data[0] || null, error: null };
        },
        then(resolve) {
          return resolve(run());
        },
      };
      return builder;
    },
  };

  return {
    store,
    client,
    getLastRpcArgs: () => lastRpcArgs,
  };
}

function buildApp(fakeDb, { userId = USER_1, role = ROLES.MEMBER } = {}) {
  return createApp({
    authMiddleware: {
      verifyToken: async () => ({ id: userId, email: 'user@example.com' }),
      buildUserClient: () => fakeDb.client,
    },
    tenantMiddleware: {
      resolveContext: async () => ({
        user: { id: userId, email: 'user@example.com', fullName: 'Test User' },
        activeTenant: {
          tenantId: TENANT_A,
          membershipId: 'mem-1',
          role,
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

test('POST /api/v1/bookings creates booking via RPC, supports idempotency, maps 23P01 to 409, and quota to 422', async () => {
  const db = createFakeBookingClient({ userId: USER_1 });
  const app = buildApp(db, { userId: USER_1, role: ROLES.MEMBER });

  // Invalid start/end rejected with 400
  await request(app)
    .post('/api/v1/bookings')
    .set('Authorization', 'Bearer tok')
    .send({
      resourceId: RESOURCE_RM,
      title: 'Bad Time',
      startAt: '2027-02-01T11:00:00Z',
      endAt: '2027-02-01T10:00:00Z',
    })
    .expect(400);

  // Create booking with idempotency key
  const created = await request(app)
    .post('/api/v1/bookings')
    .set('Authorization', 'Bearer tok')
    .set('Idempotency-Key', 'idem-abc-123')
    .send({
      resourceId: RESOURCE_RM,
      title: 'Sprint Planning',
      notes: 'Room setup',
      startAt: '2027-02-01T10:00:00Z',
      endAt: '2027-02-01T11:00:00Z',
    })
    .expect(201);

  assert.equal(created.body.data.status, 'CONFIRMED');
  assert.equal(created.body.data.cleanupEndAt, '2027-02-01T11:15:00.000Z');
  assert.equal(db.getLastRpcArgs().fnName, 'create_booking_tx');
  assert.equal(db.getLastRpcArgs().args.p_idempotency_key, 'idem-abc-123');

  // Replay with same Idempotency-Key returns same booking ID
  const replay = await request(app)
    .post('/api/v1/bookings')
    .set('Authorization', 'Bearer tok')
    .set('Idempotency-Key', 'idem-abc-123')
    .send({
      resourceId: RESOURCE_RM,
      title: 'Sprint Planning',
      startAt: '2027-02-01T10:00:00Z',
      endAt: '2027-02-01T11:00:00Z',
    })
    .expect(201);
  assert.equal(replay.body.data.id, created.body.data.id);

  // Overlap inside 15m cleanup buffer maps 23P01 -> 409 Conflict
  const conflict = await request(app)
    .post('/api/v1/bookings')
    .set('Authorization', 'Bearer tok')
    .send({
      resourceId: RESOURCE_RM,
      title: 'Cleanup Overlap',
      startAt: '2027-02-01T11:10:00Z',
      endAt: '2027-02-01T12:00:00Z',
    })
    .expect(409);
  assert.equal(conflict.body.error.code, 'BOOKING_CONFLICT');

  // Quota violation maps P0001 -> 422 QUOTA_EXCEEDED
  const quota = await request(app)
    .post('/api/v1/bookings')
    .set('Authorization', 'Bearer tok')
    .send({
      resourceId: RESOURCE_RM,
      title: 'Marathon Meeting',
      startAt: '2027-02-02T08:00:00Z',
      endAt: '2027-02-02T20:00:00Z',
    })
    .expect(422);
  assert.equal(quota.body.error.code, 'QUOTA_EXCEEDED');
});

test('GET /me, GET /:id, PATCH /:id, and POST /:id/cancel enforce ownership and AUDITOR read-only', async () => {
  const db = createFakeBookingClient({ userId: USER_1 });
  const ownerApp = buildApp(db, { userId: USER_1, role: ROLES.MEMBER });
  const otherApp = buildApp(db, { userId: USER_2, role: ROLES.MEMBER });
  const auditorApp = buildApp(db, { userId: USER_2, role: ROLES.AUDITOR });

  const created = await request(ownerApp)
    .post('/api/v1/bookings')
    .set('Authorization', 'Bearer tok')
    .send({
      resourceId: RESOURCE_RESTRICTED,
      title: 'Drone Shoot',
      startAt: '2027-02-03T09:00:00Z',
      endAt: '2027-02-03T10:00:00Z',
    })
    .expect(201);
  assert.equal(created.body.data.status, 'PENDING_APPROVAL');
  const bookingId = created.body.data.id;

  // Owner lists /me
  const mine = await request(ownerApp)
    .get('/api/v1/bookings/me')
    .set('Authorization', 'Bearer tok')
    .expect(200);
  assert.equal(mine.body.data.length, 1);

  // Other MEMBER cannot view/edit private booking
  await request(otherApp)
    .get(`/api/v1/bookings/${bookingId}`)
    .set('Authorization', 'Bearer tok')
    .expect(403);
  await request(otherApp)
    .patch(`/api/v1/bookings/${bookingId}`)
    .set('Authorization', 'Bearer tok')
    .send({ title: 'Hijacked' })
    .expect(403);

  // AUDITOR can read but cannot write
  await request(auditorApp)
    .get(`/api/v1/bookings/${bookingId}`)
    .set('Authorization', 'Bearer tok')
    .expect(200);
  await request(auditorApp)
    .post(`/api/v1/bookings/${bookingId}/cancel`)
    .set('Authorization', 'Bearer tok')
    .send({ reason: 'Denied' })
    .expect(403);

  // Owner edits title
  const edited = await request(ownerApp)
    .patch(`/api/v1/bookings/${bookingId}`)
    .set('Authorization', 'Bearer tok')
    .send({ title: 'Drone Shoot (Updated)' })
    .expect(200);
  assert.equal(edited.body.data.title, 'Drone Shoot (Updated)');

  // Owner cancels via RPC
  const cancelled = await request(ownerApp)
    .post(`/api/v1/bookings/${bookingId}/cancel`)
    .set('Authorization', 'Bearer tok')
    .send({ reason: 'Rescheduled' })
    .expect(200);
  assert.equal(cancelled.body.data.status, 'CANCELLED');
  assert.equal(db.getLastRpcArgs().fnName, 'cancel_booking_tx');

  // Cannot edit cancelled booking
  await request(ownerApp)
    .patch(`/api/v1/bookings/${bookingId}`)
    .set('Authorization', 'Bearer tok')
    .send({ title: 'Too Late' })
    .expect(409);
});
