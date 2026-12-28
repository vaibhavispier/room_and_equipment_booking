-- pgTAP test suite for database-level conflict prevention, 15-minute cleanup
-- boundary, cancellation, rejection, expiration, state transitions, and
-- transactional booking creation.
--
-- Run with: supabase test db (or pg_prove / psql against a DB with pgTAP installed)

BEGIN;

SELECT plan(13);

CREATE OR REPLACE FUNCTION pg_temp.act_as(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_user_id, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
END;
$$;

CREATE OR REPLACE FUNCTION pg_temp.act_as_superuser()
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM set_config('role', 'postgres', true);
  PERFORM set_config('request.jwt.claims', '', true);
END;
$$;

-- ============================================================================
-- Fixture setup
-- ============================================================================

INSERT INTO auth.users (id, email) VALUES
  ('30000000-0000-0000-0000-000000000001', 'member.c@test.local'),
  ('30000000-0000-0000-0000-000000000002', 'sitemgr.c@test.local'),
  ('30000000-0000-0000-0000-000000000003', 'auditor.c@test.local')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_profiles (id, email, full_name) VALUES
  ('30000000-0000-0000-0000-000000000001', 'member.c@test.local', 'Member C'),
  ('30000000-0000-0000-0000-000000000002', 'sitemgr.c@test.local', 'Site Manager C'),
  ('30000000-0000-0000-0000-000000000003', 'auditor.c@test.local', 'Auditor C');

INSERT INTO public.tenants (id, name, slug) VALUES
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'Tenant Conflict Test', 'tenant-conflict-test');

INSERT INTO public.offices (id, tenant_id, code, name, city, country, timezone) VALUES
  ('c1000000-0000-0000-0000-000000000001', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'BLR', 'Test BLR', 'Bengaluru', 'India', 'Asia/Kolkata');

INSERT INTO public.tenant_memberships (id, tenant_id, user_id, role, status, home_office_id) VALUES
  ('c2000000-0000-0000-0000-000000000001', 'cccccccc-cccc-cccc-cccc-cccccccccccc', '30000000-0000-0000-0000-000000000001', 'MEMBER', 'ACTIVE', 'c1000000-0000-0000-0000-000000000001'),
  ('c2000000-0000-0000-0000-000000000002', 'cccccccc-cccc-cccc-cccc-cccccccccccc', '30000000-0000-0000-0000-000000000002', 'SITE_MANAGER', 'ACTIVE', 'c1000000-0000-0000-0000-000000000001'),
  ('c2000000-0000-0000-0000-000000000003', 'cccccccc-cccc-cccc-cccc-cccccccccccc', '30000000-0000-0000-0000-000000000003', 'AUDITOR', 'ACTIVE', 'c1000000-0000-0000-0000-000000000001');

INSERT INTO public.membership_offices (tenant_id, membership_id, office_id, is_primary) VALUES
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'c2000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000001', true);

INSERT INTO public.resources (id, tenant_id, office_id, type, code, name, is_restricted, cleanup_minutes) VALUES
  ('c3000000-0000-0000-0000-000000000001', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'c1000000-0000-0000-0000-000000000001', 'ROOM', 'CONF-A', 'Conference A', false, 15),
  ('c3000000-0000-0000-0000-000000000002', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'c1000000-0000-0000-0000-000000000001', 'EQUIPMENT', 'CAM-1', 'Cinema Camera', true, 15);

-- ============================================================================
-- 1. Confirmed booking, overlap, and 15-minute cleanup boundary
-- ============================================================================

SELECT pg_temp.act_as('30000000-0000-0000-0000-000000000001');

SELECT lives_ok(
  $$
    SELECT public.create_booking_tx(
      'cccccccc-cccc-cccc-cccc-cccccccccccc',
      'c3000000-0000-0000-0000-000000000001',
      'Slot 1',
      '2027-02-01 10:00+00',
      '2027-02-01 11:00+00',
      NULL,
      'idem-slot-1'
    );
  $$,
  'Initial confirmed booking succeeds (occupied [10:00, 11:15))'
);

SELECT is(
  (
    SELECT id
    FROM public.create_booking_tx(
      'cccccccc-cccc-cccc-cccc-cccccccccccc',
      'c3000000-0000-0000-0000-000000000001',
      'Slot 1 Retry',
      '2027-02-01 10:00+00',
      '2027-02-01 11:00+00',
      NULL,
      'idem-slot-1'
    )
  ),
  (SELECT id FROM public.bookings WHERE idempotency_key = 'idem-slot-1'),
  'Idempotency replay returns the existing booking without conflict'
);

SELECT throws_ok(
  $$
    SELECT public.create_booking_tx(
      'cccccccc-cccc-cccc-cccc-cccccccccccc',
      'c3000000-0000-0000-0000-000000000001',
      'Direct Overlap',
      '2027-02-01 10:30+00',
      '2027-02-01 11:30+00'
    );
  $$,
  '23P01',
  NULL,
  'Overlapping booking rejected by GiST exclusion constraint (23P01)'
);

SELECT throws_ok(
  $$
    SELECT public.create_booking_tx(
      'cccccccc-cccc-cccc-cccc-cccccccccccc',
      'c3000000-0000-0000-0000-000000000001',
      'Inside Cleanup Buffer',
      '2027-02-01 11:10+00',
      '2027-02-01 12:00+00'
    );
  $$,
  '23P01',
  NULL,
  'Booking inside 15-minute cleanup buffer (11:10 < 11:15) rejected with 23P01'
);

SELECT lives_ok(
  $$
    SELECT public.create_booking_tx(
      'cccccccc-cccc-cccc-cccc-cccccccccccc',
      'c3000000-0000-0000-0000-000000000001',
      'Exact Cleanup Boundary',
      '2027-02-01 11:15+00',
      '2027-02-01 12:00+00'
    );
  $$,
  'Booking starting at exact end_at + 15 minutes (11:15) succeeds'
);

-- ============================================================================
-- 2. Cancellation releases availability
-- ============================================================================

SELECT lives_ok(
  $$
    SELECT public.cancel_booking_tx(
      'cccccccc-cccc-cccc-cccc-cccccccccccc',
      (SELECT id FROM public.bookings WHERE title = 'Slot 1'),
      'Moved meeting'
    );
  $$,
  'Owner can cancel confirmed booking'
);

SELECT lives_ok(
  $$
    SELECT public.create_booking_tx(
      'cccccccc-cccc-cccc-cccc-cccccccccccc',
      'c3000000-0000-0000-0000-000000000001',
      'Rebooked After Cancel',
      '2027-02-01 10:00+00',
      '2027-02-01 11:00+00'
    );
  $$,
  'Cancelled booking releases slot immediately'
);

SELECT throws_ok(
  $$
    SELECT public.transition_booking_status_tx(
      'cccccccc-cccc-cccc-cccc-cccccccccccc',
      (SELECT id FROM public.bookings WHERE title = 'Slot 1'),
      'CONFIRMED'::public.booking_status
    );
  $$,
  NULL,
  NULL,
  'Invalid transition from terminal CANCELLED state is rejected'
);

-- ============================================================================
-- 3. PENDING_APPROVAL blocks availability; REJECTED releases availability
-- ============================================================================

SELECT lives_ok(
  $$
    SELECT public.create_booking_tx(
      'cccccccc-cccc-cccc-cccc-cccccccccccc',
      'c3000000-0000-0000-0000-000000000002',
      'Camera Pending',
      '2027-02-02 09:00+00',
      '2027-02-02 10:00+00'
    );
  $$,
  'Restricted equipment booking starts in PENDING_APPROVAL'
);

SELECT throws_ok(
  $$
    SELECT public.create_booking_tx(
      'cccccccc-cccc-cccc-cccc-cccccccccccc',
      'c3000000-0000-0000-0000-000000000002',
      'Camera Overlap While Pending',
      '2027-02-02 09:30+00',
      '2027-02-02 10:30+00'
    );
  $$,
  '23P01',
  NULL,
  'PENDING_APPROVAL booking blocks overlapping slot (23P01)'
);

SELECT pg_temp.act_as('30000000-0000-0000-0000-000000000002');
SELECT lives_ok(
  $$
    SELECT public.transition_booking_status_tx(
      'cccccccc-cccc-cccc-cccc-cccccccccccc',
      (SELECT id FROM public.bookings WHERE title = 'Camera Pending'),
      'REJECTED'::public.booking_status,
      'Maintenance window'
    );
  $$,
  'SITE_MANAGER can reject pending approval booking'
);

SELECT pg_temp.act_as('30000000-0000-0000-0000-000000000001');
SELECT lives_ok(
  $$
    SELECT public.create_booking_tx(
      'cccccccc-cccc-cccc-cccc-cccccccccccc',
      'c3000000-0000-0000-0000-000000000002',
      'Camera After Reject',
      '2027-02-02 09:00+00',
      '2027-02-02 10:00+00'
    );
  $$,
  'REJECTED booking releases slot immediately'
);

-- ============================================================================
-- 4. EXPIRED releases availability (24-hour expiry worker)
-- ============================================================================

SELECT pg_temp.act_as_superuser();
UPDATE public.booking_approvals
   SET created_at = now() - interval '25 hours',
       expires_at = now() - interval '1 hour'
 WHERE booking_id = (SELECT id FROM public.bookings WHERE title = 'Camera After Reject');

SELECT public.expire_pending_approvals('cccccccc-cccc-cccc-cccc-cccccccccccc');

SELECT is(
  (SELECT status FROM public.bookings WHERE title = 'Camera After Reject'),
  'EXPIRED'::public.booking_status,
  'expire_pending_approvals marks overdue pending booking EXPIRED'
);

SELECT * FROM finish();
ROLLBACK;
