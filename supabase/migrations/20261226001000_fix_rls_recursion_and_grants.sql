-- Migration 0010: Fix 42P17 infinite recursion in RLS policies and verify grants
--
-- Two causes eliminated:
-- 1. FORCE ROW LEVEL SECURITY caused SECURITY DEFINER helpers (owned by postgres)
--    to re-enter RLS policies. Switching to NO FORCE keeps ENABLE ROW LEVEL SECURITY
--    strictly active for all anon/authenticated API requests while allowing owner
--    SECURITY DEFINER helpers to execute without recursion.
-- 2. Mutual inline policy recursion between tenant_memberships <-> membership_offices
--    and tenant_memberships <-> membership_teams. Fixed by replacing those inline
--    EXISTS subqueries with hardened SECURITY DEFINER helper functions.

-- 1. Remove FORCE while keeping ENABLE ROW LEVEL SECURITY on all 14 tables
ALTER TABLE public.tenants NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_memberships NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.offices NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.teams NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.membership_offices NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.membership_teams NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_invitations NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.resources NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.booking_series NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.bookings NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.booking_approvals NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.notification_outbox NO FORCE ROW LEVEL SECURITY;

-- 2. Hardened cycle-breaking SECURITY DEFINER helper functions
CREATE OR REPLACE FUNCTION public.is_own_active_membership(
  p_tenant_id uuid,
  p_membership_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_memberships tm
    WHERE tm.tenant_id = p_tenant_id
      AND tm.id = p_membership_id
      AND tm.user_id = auth.uid()
      AND tm.status = 'ACTIVE'
  );
$$;

CREATE OR REPLACE FUNCTION public.membership_in_assigned_office(
  p_tenant_id uuid,
  p_membership_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.membership_offices target_mo
    JOIN public.membership_offices my_mo
      ON my_mo.tenant_id = target_mo.tenant_id
     AND my_mo.office_id = target_mo.office_id
    JOIN public.tenant_memberships me
      ON me.tenant_id = my_mo.tenant_id
     AND me.id = my_mo.membership_id
    WHERE target_mo.tenant_id = p_tenant_id
      AND target_mo.membership_id = p_membership_id
      AND me.user_id = auth.uid()
      AND me.status = 'ACTIVE'
      AND me.role = 'SITE_MANAGER'
  );
$$;

CREATE OR REPLACE FUNCTION public.membership_in_led_team(
  p_tenant_id uuid,
  p_membership_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.membership_teams target_mt
    JOIN public.membership_teams my_mt
      ON my_mt.tenant_id = target_mt.tenant_id
     AND my_mt.team_id = target_mt.team_id
    JOIN public.tenant_memberships me
      ON me.tenant_id = my_mt.tenant_id
     AND me.id = my_mt.membership_id
    WHERE target_mt.tenant_id = p_tenant_id
      AND target_mt.membership_id = p_membership_id
      AND my_mt.is_lead = true
      AND me.user_id = auth.uid()
      AND me.status = 'ACTIVE'
      AND me.role = 'TEAM_LEAD'
  );
$$;

REVOKE ALL ON FUNCTION public.is_own_active_membership(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.membership_in_assigned_office(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.membership_in_led_team(uuid, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_own_active_membership(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.membership_in_assigned_office(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.membership_in_led_team(uuid, uuid) TO authenticated, service_role;

-- 3. Replace mutually-recursive policies with cycle-free versions
DROP POLICY IF EXISTS tenant_memberships_select ON public.tenant_memberships;
CREATE POLICY tenant_memberships_select
  ON public.tenant_memberships FOR SELECT
  TO authenticated
  USING (
    (user_id = auth.uid() AND status = 'ACTIVE')
    OR public.has_tenant_role(tenant_id, ARRAY['ADMIN', 'AUDITOR']::public.app_role[])
    OR public.membership_in_assigned_office(tenant_id, id)
    OR public.membership_in_led_team(tenant_id, id)
  );

DROP POLICY IF EXISTS membership_offices_select ON public.membership_offices;
CREATE POLICY membership_offices_select
  ON public.membership_offices FOR SELECT
  TO authenticated
  USING (
    public.has_tenant_role(tenant_id, ARRAY['ADMIN', 'AUDITOR']::public.app_role[])
    OR (
      public.has_tenant_role(tenant_id, ARRAY['SITE_MANAGER']::public.app_role[])
      AND public.is_office_assigned(tenant_id, office_id)
    )
    OR public.is_own_active_membership(tenant_id, membership_id)
  );

DROP POLICY IF EXISTS membership_teams_select ON public.membership_teams;
CREATE POLICY membership_teams_select
  ON public.membership_teams FOR SELECT
  TO authenticated
  USING (
    public.has_tenant_role(tenant_id, ARRAY['ADMIN', 'AUDITOR']::public.app_role[])
    OR public.is_team_lead_of(tenant_id, team_id)
    OR public.is_own_active_membership(tenant_id, membership_id)
  );

-- 4. Re-assert EXECUTE grant for service_role on expiry worker
REVOKE ALL ON FUNCTION public.expire_pending_approvals(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_pending_approvals(uuid) TO service_role;
