-- pgTAP test suite for RLS security, role policies, cross-tenant isolation,
-- self role-modification prevention, composite FKs, audit log immutability,
-- and SECURITY DEFINER search_path hardening.
--
-- Run with: supabase test db (or pg_prove / psql against a DB with pgTAP installed)

BEGIN;

SELECT plan(24);

-- Helper macro: switch simulated Supabase authenticated user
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
-- 1. Metadata & hardening assertions
-- ============================================================================

SELECT is(
  (
    SELECT count(*)::int
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'r'
      AND c.relname IN (
        'tenants','user_profiles','tenant_memberships','offices','teams',
        'membership_offices','membership_teams','tenant_invitations','resources',
        'booking_series','bookings','booking_approvals','audit_logs','notification_outbox'
      )
      AND c.relrowsecurity = true
      AND c.relforcerowsecurity = true
  ),
  14,
  'RLS is enabled and forced on all 14 tenant-owned tables'
);

SELECT is(
  (
    SELECT count(*)::int
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef = true
      AND (p.proconfig IS NULL OR NOT EXISTS (
        SELECT 1 FROM unnest(p.proconfig) cfg WHERE cfg LIKE 'search_path=%'
      ))
  ),
  0,
  'Every SECURITY DEFINER function in public sets a fixed search_path'
);

-- ============================================================================
-- 2. Fixture setup (2 isolated tenants, 5 roles + suspended user)
-- ============================================================================

INSERT INTO auth.users (id, email) VALUES
  ('10000000-0000-0000-0000-000000000001', 'member.a@test.local'),
  ('10000000-0000-0000-0000-000000000002', 'lead.a@test.local'),
  ('10000000-0000-0000-0000-000000000003', 'sitemgr.a@test.local'),
  ('10000000-0000-0000-0000-000000000004', 'admin.a@test.local'),
  ('10000000-0000-0000-0000-000000000005', 'auditor.a@test.local'),
  ('10000000-0000-0000-0000-000000000006', 'suspended.a@test.local'),
  ('20000000-0000-0000-0000-000000000001', 'admin.b@test.local')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_profiles (id, email, full_name) VALUES
  ('10000000-0000-0000-0000-000000000001', 'member.a@test.local', 'Member A'),
  ('10000000-0000-0000-0000-000000000002', 'lead.a@test.local', 'Team Lead A'),
  ('10000000-0000-0000-0000-000000000003', 'sitemgr.a@test.local', 'Site Manager A'),
  ('10000000-0000-0000-0000-000000000004', 'admin.a@test.local', 'Admin A'),
  ('10000000-0000-0000-0000-000000000005', 'auditor.a@test.local', 'Auditor A'),
  ('10000000-0000-0000-0000-000000000006', 'suspended.a@test.local', 'Suspended A'),
  ('20000000-0000-0000-0000-000000000001', 'admin.b@test.local', 'Admin B');

INSERT INTO public.tenants (id, name, slug) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Tenant Alpha', 'tenant-alpha'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Tenant Beta', 'tenant-beta');

INSERT INTO public.offices (id, tenant_id, code, name, city, country, timezone) VALUES
  ('a1000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'BLR', 'Alpha BLR', 'Bengaluru', 'India', 'Asia/Kolkata'),
  ('a1000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'LDN', 'Alpha LDN', 'London', 'United Kingdom', 'Europe/London'),
  ('b1000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'NYC', 'Beta NYC', 'New York', 'USA', 'America/New_York');

INSERT INTO public.teams (id, tenant_id, office_id, code, name) VALUES
  ('a2000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'ENG', 'Engineering'),
  ('a2000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000002', 'OPS', 'Operations');

INSERT INTO public.tenant_memberships (id, tenant_id, user_id, role, status, home_office_id) VALUES
  ('a3000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '10000000-0000-0000-0000-000000000001', 'MEMBER', 'ACTIVE', 'a1000000-0000-0000-0000-000000000001'),
  ('a3000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '10000000-0000-0000-0000-000000000002', 'TEAM_LEAD', 'ACTIVE', 'a1000000-0000-0000-0000-000000000001'),
  ('a3000000-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '10000000-0000-0000-0000-000000000003', 'SITE_MANAGER', 'ACTIVE', 'a1000000-0000-0000-0000-000000000001'),
  ('a3000000-0000-0000-0000-000000000004', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '10000000-0000-0000-0000-000000000004', 'ADMIN', 'ACTIVE', 'a1000000-0000-0000-0000-000000000001'),
  ('a3000000-0000-0000-0000-000000000005', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '10000000-0000-0000-0000-000000000005', 'AUDITOR', 'ACTIVE', 'a1000000-0000-0000-0000-000000000001'),
  ('a3000000-0000-0000-0000-000000000006', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '10000000-0000-0000-0000-000000000006', 'MEMBER', 'SUSPENDED', 'a1000000-0000-0000-0000-000000000001'),
  ('b3000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '20000000-0000-0000-0000-000000000001', 'ADMIN', 'ACTIVE', 'b1000000-0000-0000-0000-000000000001');

-- Site manager assigned ONLY to BLR office
INSERT INTO public.membership_offices (tenant_id, membership_id, office_id, is_primary) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a3000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000001', true);

-- Team Lead leads ENG only; Member belongs to ENG
INSERT INTO public.membership_teams (tenant_id, membership_id, team_id, is_lead) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a3000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000001', true),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a3000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000001', false);

INSERT INTO public.resources (id, tenant_id, office_id, type, code, name, is_restricted) VALUES
  ('a4000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'ROOM', 'RM-BLR-1', 'BLR Room 1', false),
  ('a4000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'EQUIPMENT', 'EQ-BLR-1', 'BLR Drone Kit', true),
  ('a4000000-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000002', 'EQUIPMENT', 'EQ-LDN-1', 'LDN Studio Rig', true),
  ('b4000000-0000-0000-0000-000000000001', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'b1000000-0000-0000-0000-000000000001', 'ROOM', 'RM-NYC-1', 'NYC Boardroom', false);

INSERT INTO public.bookings (id, tenant_id, office_id, resource_id, booked_by, title, start_at, end_at, cleanup_end_at, status) VALUES
  ('a5000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'a4000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Pending BLR Kit', '2027-01-10 09:00+00', '2027-01-10 10:00+00', '2027-01-10 10:15+00', 'PENDING_APPROVAL'),
  ('a5000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000002', 'a4000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'Pending LDN Rig', '2027-01-11 09:00+00', '2027-01-11 10:00+00', '2027-01-11 10:15+00', 'PENDING_APPROVAL');

INSERT INTO public.booking_approvals (id, tenant_id, office_id, booking_id, requested_by, status, expires_at) VALUES
  ('a6000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'PENDING', now() + interval '24 hours'),
  ('a6000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000002', 'a5000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'PENDING', now() + interval '24 hours');

INSERT INTO public.audit_logs (id, tenant_id, actor_user_id, actor_role, action, entity_type, entity_id) VALUES
  ('a7000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '10000000-0000-0000-0000-000000000004', 'ADMIN', 'RESOURCE_CREATED', 'resource', 'a4000000-0000-0000-0000-000000000001');

-- ============================================================================
-- 3. Composite FK cross-tenant prevention
-- ============================================================================

SELECT throws_ok(
  $$
    INSERT INTO public.resources (tenant_id, office_id, type, code, name)
    VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'b1000000-0000-0000-0000-000000000001', 'ROOM', 'BAD-FK', 'Cross Tenant Room')
  $$,
  '23503',
  NULL,
  'Cross-tenant office_id reference in resources is blocked by composite FK'
);

SELECT throws_ok(
  $$
    INSERT INTO public.bookings (tenant_id, office_id, resource_id, booked_by, title, start_at, end_at, cleanup_end_at, status)
    VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'b4000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Cross Tenant Booking', '2027-01-12 09:00+00', '2027-01-12 10:00+00', '2027-01-12 10:15+00', 'CONFIRMED')
  $$,
  '23503',
  NULL,
  'Cross-tenant resource_id reference in bookings is blocked by composite FK'
);

-- ============================================================================
-- 4. SUSPENDED user lockout
-- ============================================================================

SELECT pg_temp.act_as('10000000-0000-0000-0000-000000000006');
SELECT is((SELECT count(*)::int FROM public.tenants), 0, 'Suspended member sees 0 tenants');
SELECT is((SELECT count(*)::int FROM public.resources), 0, 'Suspended member sees 0 resources');
SELECT pg_temp.act_as_superuser();

-- ============================================================================
-- 5. MEMBER policies & cross-tenant isolation
-- ============================================================================

SELECT pg_temp.act_as('10000000-0000-0000-0000-000000000001');
SELECT is((SELECT count(*)::int FROM public.tenants), 1, 'MEMBER sees only own active tenant');
SELECT is((SELECT count(*)::int FROM public.resources WHERE tenant_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'), 0, 'MEMBER cannot see other tenant resources');
SELECT is((SELECT count(*)::int FROM public.audit_logs), 0, 'MEMBER cannot read audit logs');

SELECT lives_ok(
  $$
    INSERT INTO public.bookings (tenant_id, office_id, resource_id, booked_by, title, start_at, end_at, cleanup_end_at, status)
    VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'a4000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Valid Member Booking', '2027-01-13 09:00+00', '2027-01-13 10:00+00', '2027-01-13 10:15+00', 'CONFIRMED')
  $$,
  'MEMBER can create booking for unrestricted resource'
);

SELECT throws_ok(
  $$
    INSERT INTO public.bookings (tenant_id, office_id, resource_id, booked_by, title, start_at, end_at, cleanup_end_at, status)
    VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'a4000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'Bypass Restricted', '2027-01-14 09:00+00', '2027-01-14 10:00+00', '2027-01-14 10:15+00', 'CONFIRMED')
  $$,
  '42501',
  NULL,
  'MEMBER cannot insert CONFIRMED booking for restricted equipment'
);

UPDATE public.tenant_memberships SET role = 'ADMIN' WHERE user_id = '10000000-0000-0000-0000-000000000001';
SELECT pg_temp.act_as_superuser();

SELECT is(
  (SELECT role FROM public.tenant_memberships WHERE id = 'a3000000-0000-0000-0000-000000000001'),
  'MEMBER'::public.app_role,
  'MEMBER role remains unchanged after attempted escalation'
);

-- ============================================================================
-- 6. TEAM_LEAD policies
-- ============================================================================

SELECT pg_temp.act_as('10000000-0000-0000-0000-000000000002');
SELECT is((SELECT count(*)::int FROM public.teams WHERE code = 'ENG'), 1, 'TEAM_LEAD sees assigned team ENG');
SELECT is((SELECT count(*)::int FROM public.teams WHERE code = 'OPS'), 0, 'TEAM_LEAD cannot see unassigned team OPS');
SELECT pg_temp.act_as_superuser();

-- ============================================================================
-- 7. SITE_MANAGER office-scoped approvals & resources
-- ============================================================================

SELECT pg_temp.act_as('10000000-0000-0000-0000-000000000003');
SELECT is((SELECT count(*)::int FROM public.booking_approvals WHERE office_id = 'a1000000-0000-0000-0000-000000000001'), 1, 'SITE_MANAGER sees approvals for assigned BLR office');
SELECT is((SELECT count(*)::int FROM public.booking_approvals WHERE office_id = 'a1000000-0000-0000-0000-000000000002'), 0, 'SITE_MANAGER cannot see approvals for unassigned LDN office');
SELECT lives_ok(
  $$
    UPDATE public.booking_approvals
    SET status = 'APPROVED', decided_by = '10000000-0000-0000-0000-000000000003', decided_at = now()
    WHERE id = 'a6000000-0000-0000-0000-000000000001'
  $$,
  'SITE_MANAGER can approve pending request in assigned office'
);
SELECT pg_temp.act_as_superuser();

-- ============================================================================
-- 8. ADMIN policies (cannot change own role; cannot access other tenant)
-- ============================================================================

SELECT pg_temp.act_as('10000000-0000-0000-0000-000000000004');
SELECT is((SELECT count(*)::int FROM public.audit_logs), 1, 'ADMIN reads own tenant audit logs');
SELECT is((SELECT count(*)::int FROM public.resources WHERE tenant_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'), 0, 'ADMIN cannot read other tenant resources');
UPDATE public.tenant_memberships SET role = 'MEMBER' WHERE id = 'a3000000-0000-0000-0000-000000000004';
SELECT pg_temp.act_as_superuser();
SELECT is(
  (SELECT role FROM public.tenant_memberships WHERE id = 'a3000000-0000-0000-0000-000000000004'),
  'ADMIN'::public.app_role,
  'ADMIN cannot modify their own role via RLS'
);

-- ============================================================================
-- 9. AUDITOR read-only policies & audit_logs immutability
-- ============================================================================

SELECT pg_temp.act_as('10000000-0000-0000-0000-000000000005');
SELECT is((SELECT count(*)::int FROM public.audit_logs), 1, 'AUDITOR reads own tenant audit logs');
SELECT throws_ok(
  $$
    INSERT INTO public.bookings (tenant_id, office_id, resource_id, booked_by, title, start_at, end_at, cleanup_end_at, status)
    VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a1000000-0000-0000-0000-000000000001', 'a4000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000005', 'Auditor Cannot Book', '2027-01-15 09:00+00', '2027-01-15 10:00+00', '2027-01-15 10:15+00', 'CONFIRMED')
  $$,
  '42501',
  NULL,
  'AUDITOR cannot insert bookings'
);
SELECT throws_ok(
  $$
    DELETE FROM public.audit_logs WHERE id = 'a7000000-0000-0000-0000-000000000001'
  $$,
  '42501',
  NULL,
  'AUDITOR cannot delete audit logs'
);
SELECT pg_temp.act_as_superuser();

SELECT throws_ok(
  $$
    UPDATE public.audit_logs SET action = 'TAMPERED' WHERE id = 'a7000000-0000-0000-0000-000000000001'
  $$,
  '55000',
  NULL,
  'audit_logs rejects UPDATE even for privileged trigger path'
);

SELECT * FROM finish();
ROLLBACK;
