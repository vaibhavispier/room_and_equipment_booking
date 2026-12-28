import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { ROLES } from '../../src/config/permissions.js';
import { runApprovalExpirySweep } from '../../src/services/approvalService.js';

const TENANT_A = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const OFFICE_BLR = 'a1000000-0000-0000-0000-000000000001';
const OFFICE_LDN = 'a1000000-0000-0000-0000-000000000002';
const APPROVAL_BLR = 'a6000000-0000-0000-0000-000000000001';
const APPROVAL_LDN = 'a6000000-0000-0000-0000-000000000002';
const APPROVAL_EXPIRED = 'a6000000-0000-0000-0000-000000000003';
const BOOKING_BLR = 'a5000000-0000-0000-0000-000000000001';
const BOOKING_EXPIRED = 'a5000000-0000-0000-0000-000000000003';
const MEMBER_ID = '10000000-0000-0000-0000-000000000001';
const SM_ID = '10000000-0000-0000-0000-000000000003';

function createFakeApprovalsDb() {
  const now = Date.now();
  const store = {
    booking_approvals: [
      {
        id: APPROVAL_BLR,
        tenant_id: TENANT_A,
        office_id: OFFICE_BLR,
        booking_id: BOOKING_BLR,
        series_id: null,
        requested_by: MEMBER_ID,
        status: 'PENDING',
        decided_by: null,
        decision_reason: null,
        decided_at: null,
        expires_at: new Date(now + 24 * 3600 * 1000).toISOString(),
        created_at: new Date(now).toISOString(),
        updated_at: new Date(now).toISOString(),
      },
      {
        id: APPROVAL_LDN,
        tenant_id: TENANT_A,
        office_id: OFFICE_LDN,
        booking_id: 'a5000000-0000-0000-0000-000000000002',
        series_id: null,
        requested_by: MEMBER_ID,
        status: 'PENDING',
        decided_by: null,
        decision_reason: null,
        decided_at: null,
        expires_at: new Date(now + 24 * 3600 * 1000).toISOString(),
        created_at: new Date(now).toISOString(),
        updated_at: new Date(now).toISOString(),
      },
      {
        id: APPROVAL_EXPIRED,
        tenant_id: TENANT_A,
        office_id: OFFICE_BLR,
        booking_id: BOOKING_EXPIRED,
        series_id: null,
        requested_by: MEMBER_ID,
        status: 'PENDING',
        decided_by: null,
        decision_reason: null,
        decided_at: null,
        expires_at: new Date(now - 60 * 1000).toISOString(), // already expired
        created_at: new Date(now - 25 * 3600 * 1000).toISOString(),
        updated_at: new Date(now - 25 * 3600 * 1000).toISOString(),
      },
    ],
    bookings: [
      { id: BOOKING_BLR, status: 'PENDING_APPROVAL' },
      { id: 'a5000000-0000-0000-0000-000000000002', status: 'PENDING_APPROVAL' },
      { id: BOOKING_EXPIRED, status: 'PENDING_APPROVAL' },
    ],
    audit_logs: [],
    notification_outbox: [],
  };

  function enqueueNotification(entry) {
    if (store.notification_outbox.some((n) => n.dedupe_key === entry.dedupe_key)) {
      return;
    }
    store.notification_outbox.push(entry);
  }

  function makeClient({ userId, role, assignedOfficeIds }) {
    return {
      async rpc(fnName, args) {
        if (fnName === 'decide_approval_tx') {
          if (role !== ROLES.SITE_MANAGER) {
            return { data: null, error: { code: '42501', message: 'Only SITE_MANAGER may decide' } };
          }
          const approval = store.booking_approvals.find(
            (a) => a.tenant_id === args.p_tenant_id && a.id === args.p_approval_id
          );
          if (!approval) {
            return { data: null, error: { code: 'P0002', message: 'Approval not found' } };
          }
          if (!assignedOfficeIds.includes(approval.office_id)) {
            return { data: null, error: { code: '42501', message: 'SITE_MANAGER is not assigned to this office' } };
          }
          if (approval.status !== 'PENDING') {
            return {
              data: null,
              error: { code: 'P0001', message: `Approval request has already been finalized with status ${approval.status}` },
            };
          }

          const booking = store.bookings.find((b) => b.id === approval.booking_id);

          // Lazy expiry release race guard
          if (Date.parse(approval.expires_at) <= Date.now()) {
            approval.status = 'EXPIRED';
            approval.decision_reason = 'Approval expired after 24 hours';
            approval.decided_at = new Date().toISOString();
            if (booking) booking.status = 'EXPIRED';
            store.audit_logs.push({ action: 'APPROVAL_EXPIRED', entity_id: approval.id, actor_user_id: userId });
            enqueueNotification({
              dedupe_key: `approval-expired:${approval.id}`,
              event_type: 'APPROVAL_EXPIRED',
              recipient_user_id: approval.requested_by,
            });
            return { data: { ...approval }, error: null };
          }

          approval.status = args.p_decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
          approval.decided_by = userId;
          approval.decision_reason = args.p_reason;
          approval.decided_at = new Date().toISOString();
          if (booking) {
            booking.status = args.p_decision === 'APPROVE' ? 'CONFIRMED' : 'REJECTED';
          }
          store.audit_logs.push({
            action: `APPROVAL_${approval.status}`,
            entity_id: approval.id,
            actor_user_id: userId,
          });
          enqueueNotification({
            dedupe_key: `approval-decided:${approval.id}:${approval.status}`,
            event_type: `APPROVAL_${approval.status}`,
            recipient_user_id: approval.requested_by,
          });
          return { data: { ...approval }, error: null };
        }

        if (fnName === 'expire_pending_approvals') {
          let expired = 0;
          for (const approval of store.booking_approvals) {
            if (approval.status === 'PENDING' && Date.parse(approval.expires_at) <= Date.now()) {
              approval.status = 'EXPIRED';
              approval.decision_reason = 'Approval expired after 24 hours';
              approval.decided_at = new Date().toISOString();
              const booking = store.bookings.find((b) => b.id === approval.booking_id);
              if (booking) booking.status = 'EXPIRED';
              store.audit_logs.push({ action: 'APPROVAL_EXPIRED', entity_id: approval.id, actor_user_id: null });
              enqueueNotification({
                dedupe_key: `approval-expired:${approval.id}`,
                event_type: 'APPROVAL_EXPIRED',
                recipient_user_id: approval.requested_by,
              });
              expired += 1;
            }
          }
          return { data: expired, error: null };
        }

        return { data: null, error: { code: '42883', message: 'Unknown RPC' } };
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
          limit() {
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
  }

  return { store, makeClient };
}

function buildApp(db, { userId, role, assignedOfficeIds = [] }) {
  return createApp({
    authMiddleware: {
      verifyToken: async () => ({ id: userId, email: 'user@example.com' }),
      buildUserClient: () => db.makeClient({ userId, role, assignedOfficeIds }),
    },
    tenantMiddleware: {
      resolveContext: async () => ({
        user: { id: userId, email: 'user@example.com', fullName: 'User' },
        activeTenant: {
          tenantId: TENANT_A,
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
}

test('Restricted equipment approval enforces strict SITE_MANAGER scope, rejects ADMIN & AUDITOR, handles duplicate approval, and writes audit/outbox', async () => {
  const db = createFakeApprovalsDb();
  const smApp = buildApp(db, { userId: SM_ID, role: ROLES.SITE_MANAGER, assignedOfficeIds: [OFFICE_BLR] });
  const adminApp = buildApp(db, { userId: 'admin-1', role: ROLES.ADMIN, assignedOfficeIds: [OFFICE_BLR] });
  const auditorApp = buildApp(db, { userId: 'aud-1', role: ROLES.AUDITOR });

  // ADMIN cannot decide approvals
  await request(adminApp)
    .post(`/api/v1/approvals/${APPROVAL_BLR}/approve`)
    .set('Authorization', 'Bearer tok')
    .send({})
    .expect(403);

  // AUDITOR can read but cannot write
  await request(auditorApp)
    .get('/api/v1/approvals')
    .set('Authorization', 'Bearer tok')
    .expect(200);
  await request(auditorApp)
    .post(`/api/v1/approvals/${APPROVAL_BLR}/approve`)
    .set('Authorization', 'Bearer tok')
    .send({})
    .expect(403);

  // SITE_MANAGER blocked on unassigned LDN office
  await request(smApp)
    .post(`/api/v1/approvals/${APPROVAL_LDN}/approve`)
    .set('Authorization', 'Bearer tok')
    .send({})
    .expect(403);

  // Rejection requires reason
  await request(smApp)
    .post(`/api/v1/approvals/${APPROVAL_BLR}/reject`)
    .set('Authorization', 'Bearer tok')
    .send({ reason: '' })
    .expect(400);

  // Approve succeeds atomically: booking CONFIRMED + audit + outbox
  const approved = await request(smApp)
    .post(`/api/v1/approvals/${APPROVAL_BLR}/approve`)
    .set('Authorization', 'Bearer tok')
    .send({ reason: 'Safety briefing verified' })
    .expect(200);
  assert.equal(approved.body.data.status, 'APPROVED');
  assert.equal(db.store.bookings.find((b) => b.id === BOOKING_BLR).status, 'CONFIRMED');
  assert.equal(db.store.audit_logs.length, 1);
  assert.equal(db.store.audit_logs[0].action, 'APPROVAL_APPROVED');
  assert.equal(db.store.notification_outbox.length, 1);

  // Duplicate approval fails with 409
  const dup = await request(smApp)
    .post(`/api/v1/approvals/${APPROVAL_BLR}/approve`)
    .set('Authorization', 'Bearer tok')
    .send({})
    .expect(409);
  assert.equal(dup.body.error.code, 'BOOKING_RULE_VIOLATION');
});

test('Expiration race commits EXPIRED release, returns 409 APPROVAL_EXPIRED, and background sweep is idempotent', async () => {
  const db = createFakeApprovalsDb();
  const smApp = buildApp(db, { userId: SM_ID, role: ROLES.SITE_MANAGER, assignedOfficeIds: [OFFICE_BLR] });

  // Stale approval attempt hits lazy expiry guard -> commits EXPIRED and returns 409
  const res = await request(smApp)
    .post(`/api/v1/approvals/${APPROVAL_EXPIRED}/approve`)
    .set('Authorization', 'Bearer tok')
    .send({})
    .expect(409);
  assert.equal(res.body.error.code, 'APPROVAL_EXPIRED');
  assert.equal(db.store.bookings.find((b) => b.id === BOOKING_EXPIRED).status, 'EXPIRED');
  assert.equal(db.store.notification_outbox.length, 1);

  // Subsequent background expiry sweep finds 0 remaining expired rows
  const adminClient = db.makeClient({ userId: null, role: 'service_role', assignedOfficeIds: [] });
  const sweep = await runApprovalExpirySweep({ adminClient });
  assert.equal(sweep.skipped, false);
  assert.equal(sweep.expiredCount, 0);
});
