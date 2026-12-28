-- Migration 0005: Row Level Security (RLS), hardened SECURITY DEFINER helpers,
-- role policies (MEMBER, TEAM_LEAD, SITE_MANAGER, ADMIN, AUDITOR), and audit protection.
--
-- Security invariants:
-- 1. All SECURITY DEFINER functions use a fixed search_path = public, pg_temp.
-- 2. All SECURITY DEFINER functions revoke EXECUTE from PUBLIC and grant only what is needed.
-- 3. Only ACTIVE tenant_memberships grant access.
-- 4. Users cannot modify their own role/status.
-- 5. AUDITOR is strictly read-only across the tenant.
-- 6. audit_logs is immutable and unreadable except by ADMIN and AUDITOR of that tenant.

-- ============================================================================
-- 1. Hardened SECURITY DEFINER helper functions (fixed search_path)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_active_member(p_tenant_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_memberships tm
    JOIN public.tenants t ON t.id = tm.tenant_id
    WHERE tm.tenant_id = p_tenant_id
      AND tm.user_id = auth.uid()
      AND tm.status = 'ACTIVE'
      AND t.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.current_tenant_role(p_tenant_id uuid)
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT tm.role
  FROM public.tenant_memberships tm
  JOIN public.tenants t ON t.id = tm.tenant_id
  WHERE tm.tenant_id = p_tenant_id
    AND tm.user_id = auth.uid()
    AND tm.status = 'ACTIVE'
    AND t.is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.has_tenant_role(
  p_tenant_id uuid,
  p_roles public.app_role[]
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(public.current_tenant_role(p_tenant_id) = ANY(p_roles), false);
$$;

CREATE OR REPLACE FUNCTION public.is_office_assigned(
  p_tenant_id uuid,
  p_office_id uuid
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
    JOIN public.membership_offices mo
      ON mo.tenant_id = tm.tenant_id
     AND mo.membership_id = tm.id
    WHERE tm.tenant_id = p_tenant_id
      AND tm.user_id = auth.uid()
      AND tm.status = 'ACTIVE'
      AND mo.office_id = p_office_id
  );
$$;

CREATE OR REPLACE FUNCTION public.is_team_member(
  p_tenant_id uuid,
  p_team_id uuid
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
    JOIN public.membership_teams mt
      ON mt.tenant_id = tm.tenant_id
     AND mt.membership_id = tm.id
    WHERE tm.tenant_id = p_tenant_id
      AND tm.user_id = auth.uid()
      AND tm.status = 'ACTIVE'
      AND mt.team_id = p_team_id
  );
$$;

CREATE OR REPLACE FUNCTION public.is_team_lead_of(
  p_tenant_id uuid,
  p_team_id uuid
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
    JOIN public.membership_teams mt
      ON mt.tenant_id = tm.tenant_id
     AND mt.membership_id = tm.id
    WHERE tm.tenant_id = p_tenant_id
      AND tm.user_id = auth.uid()
      AND tm.status = 'ACTIVE'
      AND tm.role = 'TEAM_LEAD'
      AND mt.team_id = p_team_id
      AND mt.is_lead = true
  );
$$;

CREATE OR REPLACE FUNCTION public.shares_tenant_with_user(p_other_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_memberships me
    JOIN public.tenant_memberships other
      ON other.tenant_id = me.tenant_id
    WHERE me.user_id = auth.uid()
      AND me.status = 'ACTIVE'
      AND other.user_id = p_other_user_id
      AND other.status = 'ACTIVE'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_resource_restricted(
  p_tenant_id uuid,
  p_resource_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (
      SELECT r.is_restricted
      FROM public.resources r
      WHERE r.tenant_id = p_tenant_id
        AND r.id = p_resource_id
    ),
    true
  );
$$;

-- Restrict execution privileges on all SECURITY DEFINER helpers
REVOKE ALL ON FUNCTION public.is_active_member(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.current_tenant_role(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.has_tenant_role(uuid, public.app_role[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_office_assigned(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_team_member(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_team_lead_of(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.shares_tenant_with_user(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_resource_restricted(uuid, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_active_member(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.current_tenant_role(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_tenant_role(uuid, public.app_role[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_office_assigned(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_team_member(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_team_lead_of(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.shares_tenant_with_user(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_resource_restricted(uuid, uuid) TO authenticated, service_role;

-- Defense-in-depth: prevent non-service callers from modifying their own role or status
CREATE OR REPLACE FUNCTION public.prevent_self_role_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NOT NULL
     AND OLD.user_id = auth.uid()
     AND (NEW.role IS DISTINCT FROM OLD.role OR NEW.status IS DISTINCT FROM OLD.status) THEN
    RAISE EXCEPTION 'Users cannot modify their own role or membership status'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_self_role_change() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.prevent_self_role_change() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_prevent_self_role_change ON public.tenant_memberships;
CREATE TRIGGER trg_prevent_self_role_change
  BEFORE UPDATE ON public.tenant_memberships
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_self_role_change();

-- ============================================================================
-- 2. Harden table-level grants (especially audit_logs)
-- ============================================================================

REVOKE UPDATE, DELETE, TRUNCATE ON public.audit_logs FROM PUBLIC, anon, authenticated;
REVOKE INSERT ON public.audit_logs FROM anon, authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;
GRANT SELECT, INSERT ON public.audit_logs TO service_role;

-- ============================================================================
-- 3. Enable and FORCE Row Level Security on all 14 tables
-- ============================================================================

ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenants FORCE ROW LEVEL SECURITY;

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles FORCE ROW LEVEL SECURITY;

ALTER TABLE public.tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_memberships FORCE ROW LEVEL SECURITY;

ALTER TABLE public.offices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.offices FORCE ROW LEVEL SECURITY;

ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams FORCE ROW LEVEL SECURITY;

ALTER TABLE public.membership_offices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_offices FORCE ROW LEVEL SECURITY;

ALTER TABLE public.membership_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_teams FORCE ROW LEVEL SECURITY;

ALTER TABLE public.tenant_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_invitations FORCE ROW LEVEL SECURITY;

ALTER TABLE public.resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resources FORCE ROW LEVEL SECURITY;

ALTER TABLE public.booking_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_series FORCE ROW LEVEL SECURITY;

ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings FORCE ROW LEVEL SECURITY;

ALTER TABLE public.booking_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_approvals FORCE ROW LEVEL SECURITY;

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;

ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_outbox FORCE ROW LEVEL SECURITY;

-- ============================================================================
-- 4. RLS Policies
-- ============================================================================

-- 4.1 tenants
CREATE POLICY tenants_select_member
  ON public.tenants FOR SELECT
  TO authenticated
  USING (public.is_active_member(id));

CREATE POLICY tenants_update_admin
  ON public.tenants FOR UPDATE
  TO authenticated
  USING (public.has_tenant_role(id, ARRAY['ADMIN']::public.app_role[]))
  WITH CHECK (public.has_tenant_role(id, ARRAY['ADMIN']::public.app_role[]));

-- 4.2 user_profiles
CREATE POLICY user_profiles_select_self_or_coworker
  ON public.user_profiles FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR public.shares_tenant_with_user(id));

CREATE POLICY user_profiles_insert_self
  ON public.user_profiles FOR INSERT
  TO authenticated
  WITH CHECK (id = auth.uid());

CREATE POLICY user_profiles_update_self
  ON public.user_profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- 4.3 tenant_memberships
CREATE POLICY tenant_memberships_select
  ON public.tenant_memberships FOR SELECT
  TO authenticated
  USING (
    (user_id = auth.uid() AND status = 'ACTIVE')
    OR public.has_tenant_role(tenant_id, ARRAY['ADMIN', 'AUDITOR']::public.app_role[])
    OR (
      public.has_tenant_role(tenant_id, ARRAY['SITE_MANAGER']::public.app_role[])
      AND EXISTS (
        SELECT 1
        FROM public.membership_offices mo
        WHERE mo.tenant_id = tenant_memberships.tenant_id
          AND mo.membership_id = tenant_memberships.id
          AND public.is_office_assigned(tenant_memberships.tenant_id, mo.office_id)
      )
    )
    OR (
      public.has_tenant_role(tenant_id, ARRAY['TEAM_LEAD']::public.app_role[])
      AND EXISTS (
        SELECT 1
        FROM public.membership_teams mt
        WHERE mt.tenant_id = tenant_memberships.tenant_id
          AND mt.membership_id = tenant_memberships.id
          AND public.is_team_lead_of(tenant_memberships.tenant_id, mt.team_id)
      )
    )
  );

CREATE POLICY tenant_memberships_insert_admin
  ON public.tenant_memberships FOR INSERT
  TO authenticated
  WITH CHECK (public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[]));

CREATE POLICY tenant_memberships_update_admin_not_self
  ON public.tenant_memberships FOR UPDATE
  TO authenticated
  USING (
    public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[])
    AND user_id <> auth.uid()
  )
  WITH CHECK (
    public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[])
    AND user_id <> auth.uid()
  );

CREATE POLICY tenant_memberships_delete_admin_not_self
  ON public.tenant_memberships FOR DELETE
  TO authenticated
  USING (
    public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[])
    AND user_id <> auth.uid()
  );

-- 4.4 offices
CREATE POLICY offices_select_member
  ON public.offices FOR SELECT
  TO authenticated
  USING (public.is_active_member(tenant_id));

CREATE POLICY offices_insert_admin
  ON public.offices FOR INSERT
  TO authenticated
  WITH CHECK (public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[]));

CREATE POLICY offices_update_admin_or_assigned_site_manager
  ON public.offices FOR UPDATE
  TO authenticated
  USING (
    public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[])
    OR (
      public.has_tenant_role(tenant_id, ARRAY['SITE_MANAGER']::public.app_role[])
      AND public.is_office_assigned(tenant_id, id)
    )
  )
  WITH CHECK (
    public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[])
    OR (
      public.has_tenant_role(tenant_id, ARRAY['SITE_MANAGER']::public.app_role[])
      AND public.is_office_assigned(tenant_id, id)
    )
  );

-- 4.5 teams
CREATE POLICY teams_select
  ON public.teams FOR SELECT
  TO authenticated
  USING (
    public.has_tenant_role(tenant_id, ARRAY['ADMIN', 'AUDITOR', 'SITE_MANAGER']::public.app_role[])
    OR public.is_team_member(tenant_id, id)
  );

CREATE POLICY teams_insert_admin
  ON public.teams FOR INSERT
  TO authenticated
  WITH CHECK (public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[]));

CREATE POLICY teams_update_admin
  ON public.teams FOR UPDATE
  TO authenticated
  USING (public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[]))
  WITH CHECK (public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[]));

CREATE POLICY teams_delete_admin
  ON public.teams FOR DELETE
  TO authenticated
  USING (public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[]));

-- 4.6 membership_offices
CREATE POLICY membership_offices_select
  ON public.membership_offices FOR SELECT
  TO authenticated
  USING (
    public.has_tenant_role(tenant_id, ARRAY['ADMIN', 'AUDITOR']::public.app_role[])
    OR (
      public.has_tenant_role(tenant_id, ARRAY['SITE_MANAGER']::public.app_role[])
      AND public.is_office_assigned(tenant_id, office_id)
    )
    OR EXISTS (
      SELECT 1
      FROM public.tenant_memberships tm
      WHERE tm.id = membership_offices.membership_id
        AND tm.tenant_id = membership_offices.tenant_id
        AND tm.user_id = auth.uid()
        AND tm.status = 'ACTIVE'
    )
  );

CREATE POLICY membership_offices_manage_admin
  ON public.membership_offices FOR ALL
  TO authenticated
  USING (public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[]))
  WITH CHECK (public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[]));

-- 4.7 membership_teams
CREATE POLICY membership_teams_select
  ON public.membership_teams FOR SELECT
  TO authenticated
  USING (
    public.has_tenant_role(tenant_id, ARRAY['ADMIN', 'AUDITOR']::public.app_role[])
    OR public.is_team_lead_of(tenant_id, team_id)
    OR EXISTS (
      SELECT 1
      FROM public.tenant_memberships tm
      WHERE tm.id = membership_teams.membership_id
        AND tm.tenant_id = membership_teams.tenant_id
        AND tm.user_id = auth.uid()
        AND tm.status = 'ACTIVE'
    )
  );

CREATE POLICY membership_teams_manage_admin
  ON public.membership_teams FOR ALL
  TO authenticated
  USING (public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[]))
  WITH CHECK (public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[]));

-- 4.8 tenant_invitations
CREATE POLICY tenant_invitations_select_admin_or_auditor
  ON public.tenant_invitations FOR SELECT
  TO authenticated
  USING (public.has_tenant_role(tenant_id, ARRAY['ADMIN', 'AUDITOR']::public.app_role[]));

CREATE POLICY tenant_invitations_manage_admin
  ON public.tenant_invitations FOR ALL
  TO authenticated
  USING (public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[]))
  WITH CHECK (public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[]));

-- 4.9 resources
CREATE POLICY resources_select_member
  ON public.resources FOR SELECT
  TO authenticated
  USING (public.is_active_member(tenant_id));

CREATE POLICY resources_insert_admin_or_site_manager
  ON public.resources FOR INSERT
  TO authenticated
  WITH CHECK (
    public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[])
    OR (
      public.has_tenant_role(tenant_id, ARRAY['SITE_MANAGER']::public.app_role[])
      AND public.is_office_assigned(tenant_id, office_id)
    )
  );

CREATE POLICY resources_update_admin_or_site_manager
  ON public.resources FOR UPDATE
  TO authenticated
  USING (
    public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[])
    OR (
      public.has_tenant_role(tenant_id, ARRAY['SITE_MANAGER']::public.app_role[])
      AND public.is_office_assigned(tenant_id, office_id)
    )
  )
  WITH CHECK (
    public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[])
    OR (
      public.has_tenant_role(tenant_id, ARRAY['SITE_MANAGER']::public.app_role[])
      AND public.is_office_assigned(tenant_id, office_id)
    )
  );

-- 4.10 booking_series
CREATE POLICY booking_series_select_member
  ON public.booking_series FOR SELECT
  TO authenticated
  USING (public.is_active_member(tenant_id));

CREATE POLICY booking_series_insert_bookers
  ON public.booking_series FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND public.has_tenant_role(
      tenant_id,
      ARRAY['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER', 'ADMIN']::public.app_role[]
    )
  );

CREATE POLICY booking_series_update_owner_or_managers
  ON public.booking_series FOR UPDATE
  TO authenticated
  USING (
    (
      created_by = auth.uid()
      AND public.has_tenant_role(
        tenant_id,
        ARRAY['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER', 'ADMIN']::public.app_role[]
      )
    )
    OR public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[])
    OR (
      public.has_tenant_role(tenant_id, ARRAY['SITE_MANAGER']::public.app_role[])
      AND public.is_office_assigned(tenant_id, office_id)
    )
  )
  WITH CHECK (
    (
      created_by = auth.uid()
      AND public.has_tenant_role(
        tenant_id,
        ARRAY['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER', 'ADMIN']::public.app_role[]
      )
    )
    OR public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[])
    OR (
      public.has_tenant_role(tenant_id, ARRAY['SITE_MANAGER']::public.app_role[])
      AND public.is_office_assigned(tenant_id, office_id)
    )
  );

-- 4.11 bookings
CREATE POLICY bookings_select_member
  ON public.bookings FOR SELECT
  TO authenticated
  USING (public.is_active_member(tenant_id));

CREATE POLICY bookings_insert_bookers
  ON public.bookings FOR INSERT
  TO authenticated
  WITH CHECK (
    booked_by = auth.uid()
    AND public.has_tenant_role(
      tenant_id,
      ARRAY['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER', 'ADMIN']::public.app_role[]
    )
    AND (
      (public.is_resource_restricted(tenant_id, resource_id) AND status = 'PENDING_APPROVAL')
      OR (NOT public.is_resource_restricted(tenant_id, resource_id) AND status = 'CONFIRMED')
    )
  );

CREATE POLICY bookings_update_owner_or_managers
  ON public.bookings FOR UPDATE
  TO authenticated
  USING (
    (
      booked_by = auth.uid()
      AND public.has_tenant_role(
        tenant_id,
        ARRAY['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER', 'ADMIN']::public.app_role[]
      )
    )
    OR public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[])
    OR (
      public.has_tenant_role(tenant_id, ARRAY['SITE_MANAGER']::public.app_role[])
      AND public.is_office_assigned(tenant_id, office_id)
    )
  )
  WITH CHECK (
    (
      booked_by = auth.uid()
      AND public.has_tenant_role(
        tenant_id,
        ARRAY['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER', 'ADMIN']::public.app_role[]
      )
      AND status IN ('CANCELLED', 'PENDING_APPROVAL', 'CONFIRMED')
      AND (
        NOT public.is_resource_restricted(tenant_id, resource_id)
        OR status <> 'CONFIRMED'
      )
    )
    OR public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[])
    OR (
      public.has_tenant_role(tenant_id, ARRAY['SITE_MANAGER']::public.app_role[])
      AND public.is_office_assigned(tenant_id, office_id)
    )
  );

-- 4.12 booking_approvals
CREATE POLICY booking_approvals_select
  ON public.booking_approvals FOR SELECT
  TO authenticated
  USING (
    (requested_by = auth.uid() AND public.is_active_member(tenant_id))
    OR public.has_tenant_role(tenant_id, ARRAY['ADMIN', 'AUDITOR']::public.app_role[])
    OR (
      public.has_tenant_role(tenant_id, ARRAY['SITE_MANAGER']::public.app_role[])
      AND public.is_office_assigned(tenant_id, office_id)
    )
  );

CREATE POLICY booking_approvals_insert_requester
  ON public.booking_approvals FOR INSERT
  TO authenticated
  WITH CHECK (
    requested_by = auth.uid()
    AND status = 'PENDING'
    AND decided_by IS NULL
    AND decided_at IS NULL
    AND public.has_tenant_role(
      tenant_id,
      ARRAY['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER', 'ADMIN']::public.app_role[]
    )
  );

CREATE POLICY booking_approvals_update_approvers
  ON public.booking_approvals FOR UPDATE
  TO authenticated
  USING (
    status = 'PENDING'
    AND expires_at > now()
    AND (
      public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[])
      OR (
        public.has_tenant_role(tenant_id, ARRAY['SITE_MANAGER']::public.app_role[])
        AND public.is_office_assigned(tenant_id, office_id)
      )
    )
  )
  WITH CHECK (
    status IN ('APPROVED', 'REJECTED')
    AND decided_by = auth.uid()
    AND decided_at IS NOT NULL
    AND (
      public.has_tenant_role(tenant_id, ARRAY['ADMIN']::public.app_role[])
      OR (
        public.has_tenant_role(tenant_id, ARRAY['SITE_MANAGER']::public.app_role[])
        AND public.is_office_assigned(tenant_id, office_id)
      )
    )
  );

-- 4.13 audit_logs (read-only for ADMIN and AUDITOR; append-only enforced by grants + trigger)
CREATE POLICY audit_logs_select_admin_or_auditor
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (public.has_tenant_role(tenant_id, ARRAY['ADMIN', 'AUDITOR']::public.app_role[]));

-- 4.14 notification_outbox (recipients may view their own IN_APP records; ADMIN/AUDITOR read-only oversight)
CREATE POLICY notification_outbox_select_own_or_admin
  ON public.notification_outbox FOR SELECT
  TO authenticated
  USING (
    (recipient_user_id = auth.uid() AND public.is_active_member(tenant_id))
    OR public.has_tenant_role(tenant_id, ARRAY['ADMIN', 'AUDITOR']::public.app_role[])
  );
