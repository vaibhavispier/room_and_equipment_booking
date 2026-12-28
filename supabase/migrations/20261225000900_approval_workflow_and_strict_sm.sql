-- Migration 0009: Atomic restricted-equipment approval workflow,
-- strict SITE_MANAGER-only approval enforcement (ADMIN does NOT inherit SITE_MANAGER),
-- race-safe 24-hour expiration, append-only audit logs, and notification outbox.

-- ============================================================================
-- 1. Align RLS policy: only assigned SITE_MANAGER may decide approvals
-- ============================================================================

DROP POLICY IF EXISTS booking_approvals_update_approvers ON public.booking_approvals;
CREATE POLICY booking_approvals_update_approvers
  ON public.booking_approvals FOR UPDATE
  TO authenticated
  USING (
    status = 'PENDING'
    AND expires_at > now()
    AND public.has_tenant_role(tenant_id, ARRAY['SITE_MANAGER']::public.app_role[])
    AND public.is_office_assigned(tenant_id, office_id)
  )
  WITH CHECK (
    status IN ('APPROVED', 'REJECTED')
    AND decided_by = auth.uid()
    AND decided_at IS NOT NULL
    AND public.has_tenant_role(tenant_id, ARRAY['SITE_MANAGER']::public.app_role[])
    AND public.is_office_assigned(tenant_id, office_id)
  );

-- ============================================================================
-- 2. Atomic approval decision RPC (approve / reject with lazy expiry release)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.decide_approval_tx(
  p_tenant_id uuid,
  p_approval_id uuid,
  p_decision text,
  p_reason text DEFAULT NULL,
  p_request_id text DEFAULT NULL
)
RETURNS public.booking_approvals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role public.app_role;
  v_approval public.booking_approvals%ROWTYPE;
  v_updated public.booking_approvals%ROWTYPE;
  v_decision text := upper(btrim(COALESCE(p_decision, '')));
  v_clean_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_target_booking_status public.booking_status;
  v_target_approval_status public.approval_status;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  IF v_decision NOT IN ('APPROVE', 'REJECT') THEN
    RAISE EXCEPTION 'Decision must be APPROVE or REJECT'
      USING ERRCODE = '22023';
  END IF;

  IF v_decision = 'REJECT' AND v_clean_reason IS NULL THEN
    RAISE EXCEPTION 'Rejection reason is required'
      USING ERRCODE = '22023';
  END IF;

  -- Live role check: strictly SITE_MANAGER (ADMIN does NOT automatically qualify)
  SELECT tm.role
    INTO v_role
  FROM public.tenant_memberships tm
  JOIN public.tenants t ON t.id = tm.tenant_id
  WHERE tm.tenant_id = p_tenant_id
    AND tm.user_id = v_user_id
    AND tm.status = 'ACTIVE'
    AND t.is_active = true;

  IF v_role IS DISTINCT FROM 'SITE_MANAGER'::public.app_role THEN
    RAISE EXCEPTION 'Only an assigned SITE_MANAGER may decide approvals'
      USING ERRCODE = '42501';
  END IF;

  -- Lock approval row to prevent duplicate/concurrent decisions
  SELECT *
    INTO v_approval
  FROM public.booking_approvals ba
  WHERE ba.tenant_id = p_tenant_id
    AND ba.id = p_approval_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Approval request not found'
      USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.is_office_assigned(p_tenant_id, v_approval.office_id) THEN
    RAISE EXCEPTION 'SITE_MANAGER is not assigned to this office'
      USING ERRCODE = '42501';
  END IF;

  IF v_approval.status <> 'PENDING'::public.approval_status THEN
    RAISE EXCEPTION 'Approval request has already been finalized with status %', v_approval.status
      USING ERRCODE = 'P0001';
  END IF;

  -- Lazy expiry safety guard: if past 24h, commit EXPIRED so resource is released immediately
  IF v_approval.expires_at <= now() THEN
    UPDATE public.booking_approvals
       SET status = 'EXPIRED'::public.approval_status,
           decision_reason = 'Approval expired after 24 hours',
           decided_at = now()
     WHERE id = v_approval.id
     RETURNING * INTO v_updated;

    IF v_approval.booking_id IS NOT NULL THEN
      UPDATE public.bookings
         SET status = 'EXPIRED'::public.booking_status
       WHERE tenant_id = p_tenant_id
         AND id = v_approval.booking_id
         AND status = 'PENDING_APPROVAL';
    ELSIF v_approval.series_id IS NOT NULL THEN
      UPDATE public.bookings
         SET status = 'EXPIRED'::public.booking_status
       WHERE tenant_id = p_tenant_id
         AND series_id = v_approval.series_id
         AND status = 'PENDING_APPROVAL';
    END IF;

    INSERT INTO public.audit_logs (
      tenant_id, actor_user_id, actor_role, action, entity_type, entity_id,
      before_data, after_data, request_id
    ) VALUES (
      p_tenant_id, v_user_id, v_role, 'APPROVAL_EXPIRED', 'booking_approval', v_updated.id,
      to_jsonb(v_approval), to_jsonb(v_updated), p_request_id
    );

    INSERT INTO public.notification_outbox (
      tenant_id, recipient_user_id, channel, event_type, payload, dedupe_key
    ) VALUES (
      p_tenant_id, v_approval.requested_by, 'IN_APP', 'APPROVAL_EXPIRED',
      jsonb_build_object(
        'approvalId', v_updated.id,
        'bookingId', v_updated.booking_id,
        'seriesId', v_updated.series_id
      ),
      'approval-expired:' || v_updated.id::text
    )
    ON CONFLICT (dedupe_key) DO NOTHING;

    RETURN v_updated;
  END IF;

  v_target_approval_status := CASE WHEN v_decision = 'APPROVE' THEN 'APPROVED'::public.approval_status ELSE 'REJECTED'::public.approval_status END;
  v_target_booking_status := CASE WHEN v_decision = 'APPROVE' THEN 'CONFIRMED'::public.booking_status ELSE 'REJECTED'::public.booking_status END;

  UPDATE public.booking_approvals
     SET status = v_target_approval_status,
         decided_by = v_user_id,
         decision_reason = v_clean_reason,
         decided_at = now()
   WHERE id = v_approval.id
   RETURNING * INTO v_updated;

  IF v_approval.booking_id IS NOT NULL THEN
    UPDATE public.bookings
       SET status = v_target_booking_status
     WHERE tenant_id = p_tenant_id
       AND id = v_approval.booking_id
       AND status = 'PENDING_APPROVAL';
  ELSIF v_approval.series_id IS NOT NULL THEN
    UPDATE public.bookings
       SET status = v_target_booking_status
     WHERE tenant_id = p_tenant_id
       AND series_id = v_approval.series_id
       AND status = 'PENDING_APPROVAL';
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, entity_type, entity_id,
    before_data, after_data, request_id
  ) VALUES (
    p_tenant_id, v_user_id, v_role,
    'APPROVAL_' || v_target_approval_status::text,
    'booking_approval', v_updated.id,
    to_jsonb(v_approval), to_jsonb(v_updated), p_request_id
  );

  INSERT INTO public.notification_outbox (
    tenant_id, recipient_user_id, channel, event_type, payload, dedupe_key
  ) VALUES (
    p_tenant_id, v_approval.requested_by, 'IN_APP',
    'APPROVAL_' || v_target_approval_status::text,
    jsonb_build_object(
      'approvalId', v_updated.id,
      'bookingId', v_updated.booking_id,
      'seriesId', v_updated.series_id,
      'status', v_updated.status,
      'reason', v_clean_reason
    ),
    'approval-decided:' || v_updated.id::text || ':' || v_updated.status::text
  )
  ON CONFLICT (dedupe_key) DO NOTHING;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.decide_approval_tx(uuid, uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.decide_approval_tx(uuid, uuid, text, text, text) TO authenticated, service_role;

-- ============================================================================
-- 3. Enhance expire_pending_approvals() to also enqueue notification_outbox
-- ============================================================================

CREATE OR REPLACE FUNCTION public.expire_pending_approvals(
  p_tenant_id uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_approval record;
  v_count integer := 0;
BEGIN
  FOR v_approval IN
    SELECT ba.id, ba.tenant_id, ba.booking_id, ba.series_id, ba.requested_by
    FROM public.booking_approvals ba
    WHERE ba.status = 'PENDING'
      AND ba.expires_at <= now()
      AND (p_tenant_id IS NULL OR ba.tenant_id = p_tenant_id)
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.booking_approvals
       SET status = 'EXPIRED'::public.approval_status,
           decision_reason = 'Approval expired after 24 hours',
           decided_at = now()
     WHERE id = v_approval.id;

    IF v_approval.booking_id IS NOT NULL THEN
      UPDATE public.bookings
         SET status = 'EXPIRED'::public.booking_status
       WHERE tenant_id = v_approval.tenant_id
         AND id = v_approval.booking_id
         AND status = 'PENDING_APPROVAL';
    ELSIF v_approval.series_id IS NOT NULL THEN
      UPDATE public.bookings
         SET status = 'EXPIRED'::public.booking_status
       WHERE tenant_id = v_approval.tenant_id
         AND series_id = v_approval.series_id
         AND status = 'PENDING_APPROVAL';
    END IF;

    INSERT INTO public.audit_logs (
      tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, after_data
    ) VALUES (
      v_approval.tenant_id, NULL, NULL, 'APPROVAL_EXPIRED', 'booking_approval', v_approval.id,
      jsonb_build_object(
        'approvalId', v_approval.id,
        'bookingId', v_approval.booking_id,
        'seriesId', v_approval.series_id
      )
    );

    INSERT INTO public.notification_outbox (
      tenant_id, recipient_user_id, channel, event_type, payload, dedupe_key
    ) VALUES (
      v_approval.tenant_id, v_approval.requested_by, 'IN_APP', 'APPROVAL_EXPIRED',
      jsonb_build_object(
        'approvalId', v_approval.id,
        'bookingId', v_approval.booking_id,
        'seriesId', v_approval.series_id
      ),
      'approval-expired:' || v_approval.id::text
    )
    ON CONFLICT (dedupe_key) DO NOTHING;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.expire_pending_approvals(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_pending_approvals(uuid) TO service_role;

-- Optional Supabase pg_cron schedule (enable pg_cron extension in Supabase Dashboard first):
-- SELECT cron.schedule(
--   'expire-pending-approvals-every-minute',
--   '* * * * *',
--   $$SELECT public.expire_pending_approvals();$$
-- );
