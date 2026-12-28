  -- pgTAP test suite for weekly quotas (MEMBER & TEAM_LEAD: 10h/office/local week),
-- cross-week splitting, cleanup exclusion, DST-safe recurrence across Bengaluru,
-- London, and New York time zones, and atomic series rollback.
--
-- Run with: supabase test db (or pg_prove / psql against a DB with pgTAP installed)

BEGIN;

SELECT plan(14);

CREATE OR REPLACE FUNCTION pg_temp.act_as(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_user_id, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
END;
$$;

-- ============================================================================
-- Fixture setup (Bengaluru, London, New York offices)
-- ============================================================================

INSERT INTO auth.users (id, email) VALUES
  ('50000000-0000-0000-0000-000000000001', 'member.q@test.local'),
  ('50000000-0000-0000-0000-000000000002', 'lead.q@test.local')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_profiles (id, email, full_name) VALUES
  ('50000000-0000-0000-0000-000000000001', 'member.q@test.local', 'Member Q'),
  ('50000000-0000-0000-0000-000000000002', 'lead.q@test.local', 'Team Lead Q');

INSERT INTO public.tenants (id, name, slug) VALUES
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'Tenant Quota Test', 'tenant-quota-test');

INSERT INTO public.offices (id, tenant_id, code, name, city, country, timezone) VALUES
  ('e1000000-0000-0000-0000-000000000001', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'BLR', 'Quota BLR', 'Bengaluru', 'India', 'Asia/Kolkata'),
  ('e1000000-0000-0000-0000-000000000002', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'LDN', 'Quota LDN', 'London', 'United Kingdom', 'Europe/London'),
  ('e1000000-0000-0000-0000-000000000003', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'NYC', 'Quota NYC', 'New York', 'USA', 'America/New_York');

INSERT INTO public.tenant_memberships (id, tenant_id, user_id, role, status, home_office_id) VALUES
  ('e2000000-0000-0000-0000-000000000001', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '50000000-0000-0000-0000-000000000001', 'MEMBER', 'ACTIVE', 'e1000000-0000-0000-0000-000000000001'),
  ('e2000000-0000-0000-0000-000000000002', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '50000000-0000-0000-0000-000000000002', 'TEAM_LEAD', 'ACTIVE', 'e1000000-0000-0000-0000-000000000001');

INSERT INTO public.resources (id, tenant_id, office_id, type, code, name, is_restricted, cleanup_minutes) VALUES
  ('e3000000-0000-0000-0000-000000000001', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'e1000000-0000-0000-0000-000000000001', 'ROOM', 'BLR-Q1', 'BLR Room Q1', false, 15),
  ('e3000000-0000-0000-0000-000000000002', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'e1000000-0000-0000-0000-000000000002', 'ROOM', 'LDN-Q1', 'LDN Room Q1', false, 15),
  ('e3000000-0000-0000-0000-000000000003', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'e1000000-0000-0000-0000-000000000003', 'ROOM', 'NYC-Q1', 'NYC Room Q1', false, 15);

-- ============================================================================
-- 1. Cross-week splitting helper (Bengaluru UTC+05:30)
-- ============================================================================

-- Sunday 2027-01-10 22:00 IST -> Monday 2027-01-11 02:00 IST (2h in week 1, 2h in week 2)
SELECT is(
  (
    SELECT array_agg(overlap_seconds ORDER BY week_start_date)
    FROM public.split_booking_into_local_weeks(
      '2027-01-10 22:00:00 Asia/Kolkata'::timestamptz,
      '2027-01-11 02:00:00 Asia/Kolkata'::timestamptz,
      'Asia/Kolkata'
    )
  ),
  ARRAY[7200::numeric, 7200::numeric],
  'Cross-week booking splits cleanly at Monday 00:00 Asia/Kolkata (2h + 2h)'
);

-- ============================================================================
-- 2. MEMBER 10-hour weekly quota (cleanup time excluded)
-- ============================================================================

SELECT pg_temp.act_as('50000000-0000-0000-0000-000000000001');

SELECT lives_ok(
  $$
    SELECT public.create_booking_tx(
      'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      'e3000000-0000-0000-0000-000000000001',
      'Block 1 (5h)',
      '2027-01-11 09:00:00 Asia/Kolkata'::timestamptz,
      '2027-01-11 14:00:00 Asia/Kolkata'::timestamptz
    );
    SELECT public.create_booking_tx(
      'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      'e3000000-0000-0000-0000-000000000001',
      'Block 2 (5h exact cap)',
      '2027-01-12 09:00:00 Asia/Kolkata'::timestamptz,
      '2027-01-12 14:00:00 Asia/Kolkata'::timestamptz
    );
  $$,
  'MEMBER can book exactly 10 hours in one local week (cleanup excluded)'
);

SELECT throws_ok(
  $$
    SELECT public.create_booking_tx(
      'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      'e3000000-0000-0000-0000-000000000001',
      'Exceed by 1 minute',
      '2027-01-13 09:00:00 Asia/Kolkata'::timestamptz,
      '2027-01-13 09:01:00 Asia/Kolkata'::timestamptz
    );
  $$,
  'P0001',
  NULL,
  'MEMBER booking exceeding 10h local weekly limit is rejected'
);

SELECT lives_ok(
  $$
    SELECT public.cancel_booking_tx(
      'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      (SELECT id FROM public.bookings WHERE title = 'Block 2 (5h exact cap)'),
      'Freeing quota'
    );
    SELECT public.create_booking_tx(
      'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      'e3000000-0000-0000-0000-000000000001',
      'Rebook within freed quota',
      '2027-01-13 09:00:00 Asia/Kolkata'::timestamptz,
      '2027-01-13 12:00:00 Asia/Kolkata'::timestamptz
    );
  $$,
  'Cancelled booking is excluded from weekly quota calculation'
);

-- Separate office has its own independent 10-hour weekly quota
SELECT lives_ok(
  $$
    SELECT public.create_booking_tx(
      'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      'e3000000-0000-0000-0000-000000000002',
      'LDN Independent Quota',
      '2027-01-11 09:00:00 Europe/London'::timestamptz,
      '2027-01-11 12:00:00 Europe/London'::timestamptz
    );
  $$,
  'Weekly quota is tracked independently per office'
);

-- ============================================================================
-- 3. TEAM_LEAD shares default 10-hour weekly quota
-- ============================================================================

SELECT pg_temp.act_as('50000000-0000-0000-0000-000000000002');

SELECT lives_ok(
  $$
    SELECT public.create_booking_tx(
      'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      'e3000000-0000-0000-0000-000000000001',
      'Lead 10h Booking',
      '2027-01-18 08:00:00 Asia/Kolkata'::timestamptz,
      '2027-01-18 18:00:00 Asia/Kolkata'::timestamptz
    );
  $$,
  'TEAM_LEAD can book up to 10h in one local week'
);

SELECT throws_ok(
  $$
    SELECT public.create_booking_tx(
      'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      'e3000000-0000-0000-0000-000000000001',
      'Lead Over Quota',
      '2027-01-19 09:00:00 Asia/Kolkata'::timestamptz,
      '2027-01-19 10:00:00 Asia/Kolkata'::timestamptz
    );
  $$,
  'P0001',
  NULL,
  'TEAM_LEAD exceeding default 10h local weekly limit is rejected'
);

-- ============================================================================
-- 4. DST-safe recurrence: London spring-forward & New York fall-back
-- ============================================================================

SELECT pg_temp.act_as('50000000-0000-0000-0000-000000000001');

-- London clocks spring forward on Sunday 2027-03-28 (GMT -> BST)
SELECT lives_ok(
  $$
    SELECT public.create_recurring_booking_tx(
      'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      'e3000000-0000-0000-0000-000000000002',
      'LDN DST Daily',
      'DAILY'::public.recurrence_frequency,
      1,
      NULL,
      '2027-03-27'::date,
      '2027-03-29'::date,
      '09:00'::time,
      '10:00'::time
    );
  $$,
  'London DAILY recurrence across GMT->BST DST transition succeeds'
);

SELECT is(
  (
    SELECT array_agg(start_at AT TIME ZONE 'Europe/London' ORDER BY start_at)
    FROM public.bookings
    WHERE title = 'LDN DST Daily'
  ),
  ARRAY['2027-03-27 09:00:00'::timestamp, '2027-03-28 09:00:00'::timestamp, '2027-03-29 09:00:00'::timestamp],
  'London recurrence preserves 09:00 local wall-clock time across DST spring-forward'
);

-- London spring-forward nonexistent local time (2027-03-28 01:30 skipped)
SELECT throws_ok(
  $$
    SELECT public.create_recurring_booking_tx(
      'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      'e3000000-0000-0000-0000-000000000002',
      'LDN Skipped Hour',
      'DAILY'::public.recurrence_frequency,
      1,
      NULL,
      '2027-03-27'::date,
      '2027-03-29'::date,
      '01:30'::time,
      '02:30'::time
    );
  $$,
  '22007',
  NULL,
  'Nonexistent DST spring-forward local time rejects entire series'
);

-- New York clocks fall back on Sunday 2027-11-07 (EDT -> EST)
SELECT lives_ok(
  $$
    SELECT public.create_recurring_booking_tx(
      'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      'e3000000-0000-0000-0000-000000000003',
      'NYC DST Daily',
      'DAILY'::public.recurrence_frequency,
      1,
      NULL,
      '2027-11-06'::date,
      '2027-11-08'::date,
      '09:00'::time,
      '10:00'::time
    );
  $$,
  'New York DAILY recurrence across EDT->EST DST transition succeeds'
);

SELECT is(
  (
    SELECT array_agg(start_at AT TIME ZONE 'America/New_York' ORDER BY start_at)
    FROM public.bookings
    WHERE title = 'NYC DST Daily'
  ),
  ARRAY['2027-11-06 09:00:00'::timestamp, '2027-11-07 09:00:00'::timestamp, '2027-11-08 09:00:00'::timestamp],
  'New York recurrence preserves 09:00 local wall-clock time across DST fall-back'
);

-- ============================================================================
-- 5. Recurrence horizon limit (>12 weeks) and atomic rollback on single conflict
-- ============================================================================

SELECT throws_ok(
  $$
    SELECT public.create_recurring_booking_tx(
      'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      'e3000000-0000-0000-0000-000000000001',
      'Too Long Series',
      'WEEKLY'::public.recurrence_frequency,
      1,
      ARRAY[1],
      '2027-04-05'::date,
      '2027-06-28'::date, -- 84 days after start (> 83)
      '10:00'::time,
      '11:00'::time
    );
  $$,
  '22023',
  NULL,
  'Recurrence exceeding 12 weeks (84 days inclusive) is rejected'
);

-- Conflict on day 2 of a 3-day series rolls back day 1 and day 3 atomically
SELECT throws_ok(
  $$
    SELECT public.create_recurring_booking_tx(
      'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      'e3000000-0000-0000-0000-000000000002',
      'Partial Conflict Series',
      'DAILY'::public.recurrence_frequency,
      1,
      NULL,
      '2027-03-26'::date,
      '2027-03-28'::date,
      '09:00'::time,
      '10:00'::time
    );
  $$,
  '23P01',
  NULL,
  'Series with conflict on one occurrence rolls back atomically (23P01)'
);

SELECT * FROM finish();
ROLLBACK;
