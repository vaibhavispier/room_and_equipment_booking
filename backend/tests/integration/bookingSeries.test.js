import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { ROLES } from '../../src/config/permissions.js';
import { expandRecurrenceSeries } from '../../src/utils/recurrence.js';

const TENANT_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const OFFICE_LDN = 'a1000000-0000-0000-0000-000000000002';
const RESOURCE_LDN = 'a4000000-0000-0000-0000-000000000002';
const USER_1 = '10000000-0000-0000-0000-000000000001';
const USER_2 = '10000000-0000-0000-0000-000000000002';

function createFakeSeriesDb() {
  const store = {
    offices: [{ id: OFFICE_LDN, tenant_id: TENANT_A, timezone: 'Europe/London' }],
    resources: [
      {
        id: RESOURCE_LDN,
        tenant_id: TENANT_A,
        office_id: OFFICE_LDN,
        is_active: true,
        is_restricted: false,
        cleanup_minutes: 15,
      },
    ],
    booking_series: [],
    bookings: [],
  };

  const client = {
    async rpc(fnName, args) {
      if (fnName !== 'create_recurring_booking_tx') {
        return { data: null, error: { code: '42883', message: 'Unknown RPC' } };
      }

      const office = store.offices.find((o) => o.id === OFFICE_LDN);
      const occs = expandRecurrenceSeries({
        frequency: args.p_frequency,
        intervalCount: args.p_interval_count,
        daysOfWeek: args.p_days_of_week,
        localStartDate: args.p_local_start_date,
        localEndDate: args.p_local_end_date,
        localStartTime: args.p_local_start_time,
        localEndTime: args.p_local_end_time,
        timeZone: office.timezone,
      });

      // Atomic conflict simulation across ALL occurrences
      for (const occ of occs) {
        const sMs = Date.parse(occ.startAt);
        const cMs = Date.parse(occ.endAt) + 15 * 60 * 1000;
        const hit = store.bookings.some(
          (b) =>
            b.resource_id === args.p_resource_id &&
            ['CONFIRMED', 'PENDING_APPROVAL'].includes(b.status) &&
            sMs < Date.parse(b.cleanup_end_at) &&
            cMs > Date.parse(b.start_at)
        );
        if (hit) {
          return { data: null, error: { code: '23P01', message: 'exclusion_violation' } };
        }
      }

      // Commit entire series atomically
      const now = new Date().toISOString();
      const seriesRow = {
        id: crypto.randomUUID(),
        tenant_id: args.p_tenant_id,
        office_id: OFFICE_LDN,
        resource_id: args.p_resource_id,
        created_by: USER_1,
        title: args.p_title,
        notes: args.p_notes,
        frequency: args.p_frequency,
        interval_count: args.p_interval_count,
        days_of_week: args.p_days_of_week,
        timezone: office.timezone,
        local_start_date: args.p_local_start_date,
        local_end_date: args.p_local_end_date,
        local_start_time: args.p_local_start_time,
        local_end_time: args.p_local_end_time,
        created_at: now,
        updated_at: now,
      };
      store.booking_series.push(seriesRow);

      for (const occ of occs) {
        store.bookings.push({
          id: crypto.randomUUID(),
          tenant_id: args.p_tenant_id,
          office_id: OFFICE_LDN,
          resource_id: args.p_resource_id,
          series_id: seriesRow.id,
          booked_by: USER_1,
          title: args.p_title,
          start_at: occ.startAt,
          end_at: occ.endAt,
          cleanup_end_at: new Date(Date.parse(occ.endAt) + 15 * 60 * 1000).toISOString(),
          status: 'CONFIRMED',
          cancelled_at: null,
        });
      }

      return { data: { ...seriesRow }, error: null };
    },

    from(table) {
      const filters = [];
      const builder = {
        select() {
          return builder;
        },
        eq(c, v) {
          filters.push([c, v]);
          return builder;
        },
        order() {
          return builder;
        },
        async maybeSingle() {
          const rows = store[table].filter((r) => filters.every(([c, v]) => r[c] === v));
          return { data: rows[0] || null, error: null };
        },
        then(resolve) {
          const rows = store[table].filter((r) => filters.every(([c, v]) => r[c] === v));
          return resolve({ data: rows, error: null });
        },
      };
      return builder;
    },
  };

  return { store, client };
}

function buildApp(db, { userId = USER_1, role = ROLES.MEMBER } = {}) {
  return createApp({
    authMiddleware: {
      verifyToken: async () => ({ id: userId, email: 'user@example.com' }),
      buildUserClient: () => db.client,
    },
    tenantMiddleware: {
      resolveContext: async () => ({
        user: { id: userId, email: 'user@example.com', fullName: 'Test' },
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

test('POST /api/v1/booking-series creates DST-safe series atomically and GET /:id enforces privacy', async () => {
  const db = createFakeSeriesDb();
  const ownerApp = buildApp(db, { userId: USER_1, role: ROLES.MEMBER });
  const otherApp = buildApp(db, { userId: USER_2, role: ROLES.MEMBER });
  const auditorApp = buildApp(db, { userId: USER_2, role: ROLES.AUDITOR });

  // Nonexistent spring-forward time rejected before commit (0 rows created)
  const badDst = await request(ownerApp)
    .post('/api/v1/booking-series')
    .set('Authorization', 'Bearer tok')
    .send({
      resourceId: RESOURCE_LDN,
      title: 'Skipped Hour',
      frequency: 'DAILY',
      localStartDate: '2027-03-27',
      localEndDate: '2027-03-29',
      localStartTime: '01:30',
      localEndTime: '02:30',
    })
    .expect(422);
  assert.equal(badDst.body.error.code, 'NONEXISTENT_LOCAL_TIME');
  assert.equal(db.store.booking_series.length, 0);

  // Valid London GMT->BST series succeeds
  const created = await request(ownerApp)
    .post('/api/v1/booking-series')
    .set('Authorization', 'Bearer tok')
    .send({
      resourceId: RESOURCE_LDN,
      title: 'LDN Morning Standup',
      frequency: 'DAILY',
      localStartDate: '2027-03-27',
      localEndDate: '2027-03-29',
      localStartTime: '09:00',
      localEndTime: '10:00',
    })
    .expect(201);

  assert.equal(created.body.data.timezone, 'Europe/London');
  assert.equal(created.body.data.occurrenceCount, 3);
  assert.equal(created.body.data.ambiguousResolution, 'EARLIEST_UTC');
  assert.equal(created.body.data.occurrences[0].startAt, '2027-03-27T09:00:00.000Z');
  assert.equal(created.body.data.occurrences[1].startAt, '2027-03-28T08:00:00.000Z');

  // Overlapping series on even 1 day rolls back ALL days (409)
  const beforeCount = db.store.booking_series.length;
  const conflict = await request(ownerApp)
    .post('/api/v1/booking-series')
    .set('Authorization', 'Bearer tok')
    .send({
      resourceId: RESOURCE_LDN,
      title: 'Conflicting Series',
      frequency: 'DAILY',
      localStartDate: '2027-03-26',
      localEndDate: '2027-03-28',
      localStartTime: '09:00',
      localEndTime: '10:00',
    })
    .expect(409);
  assert.equal(conflict.body.error.code, 'BOOKING_CONFLICT');
  assert.equal(db.store.booking_series.length, beforeCount);

  // GET /:id privacy: owner & AUDITOR allowed, other MEMBER denied (403)
  const seriesId = created.body.data.id;
  await request(ownerApp)
    .get(`/api/v1/booking-series/${seriesId}`)
    .set('Authorization', 'Bearer tok')
    .expect(200);
  await request(auditorApp)
    .get(`/api/v1/booking-series/${seriesId}`)
    .set('Authorization', 'Bearer tok')
    .expect(200);
  await request(otherApp)
    .get(`/api/v1/booking-series/${seriesId}`)
    .set('Authorization', 'Bearer tok')
    .expect(403);

  // AUDITOR cannot create series
  await request(auditorApp)
    .post('/api/v1/booking-series')
    .set('Authorization', 'Bearer tok')
    .send({
      resourceId: RESOURCE_LDN,
      title: 'Auditor Series',
      frequency: 'WEEKLY',
      daysOfWeek: [1],
      localStartDate: '2027-04-05',
      localEndDate: '2027-04-12',
      localStartTime: '09:00',
      localEndTime: '10:00',
    })
    .expect(403);
});
