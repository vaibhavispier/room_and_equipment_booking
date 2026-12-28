-- Migration 0006: Database-level reservation conflict prevention and
-- safe transactional functions for booking creation, cancellation,
-- status transitions, and 24-hour approval expiration.
--
-- The partial GiST exclusion constraint on bookings:
--   EXCLUDE USING gist (resource_id WITH =, occupied_range WITH &&)
--   WHERE (status IN ('CONFIRMED', 'PENDING_APPROVAL'))
-- with occupied_range = tstzrange(start_at, cleanup_end_at, '[)')
-- and cleanup_end_at >= end_at + interval '15 minutes'
-- is the FINAL AUTHORITY against overlapping reservations.

-- ============================================================================
-- 1. Guard trigger enforcing valid booking status transitions
-- ============================================================================

CREATE OR REPLACE FUNCTION public.enforce_booking_status_transition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status = 'PENDING_APPROVAL'
       AND NEW.status IN ('CONFIRMED', 'REJECTED', 'CANCELLED', 'EXPIRED') THEN
      RETURN NEW;
    ELSIF OLD.status = 'CONFIRMED'
       AND NEW.status IN ('CANCELLED') THEN
      RETURN NEW;
    ELSE
      RAISE EXCEPTION 'Invalid booking status transition: % -> %', OLD.status, NEW.status
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bookings_status_transition ON public.bookings;
CREATE TRIGGER trg_bookings_status_transition
  BEFORE UPDATE OF status ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_booking_status_transition();

-- ============================================================================
-- 2. UX-only availability query (NOT the concurrency authority)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_slot_available(
  p_tenant_id uuid,
  p_resource_id uuid,
  p_start_at timestamptz,
  p_end_at timestamptz,
  p_cleanup_minutes integer DEFAULT 15
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.is_active_member(p_tenant_id)
    AND p_end_at > p_start_at
    AND NOT EXISTS (
      SELECT 1
      FROM public.bookings b
      WHERE b.tenant_id = p_tenant_id
        AND b.resource_id = p_resource_id
        AND b.status IN ('CONFIRMED', 'PENDING_APPROVAL')
        AND b.occupied_range && tstzrange(
          p_start_at,
          p_end_at + make_interval(mins => GREATEST(COALESCE(p_cleanup_minutes, 15), 15)),
          '[)'
        )
    );
$$;

REVOKE ALL ON FUNCTION public.is_slot_available(uuid, uuid, timestamptz, timestamptz, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_slot_available(uuid, uuid, timestamptz, timestamptz, integer) TO authenticated, service_role;

-- ============================================================================
-- 3. Transactional single-booking creation (relies on GiST EXCLUDE constraint)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_booking_tx(
  p_tenant_id uuid,
  p_resource_id uuid,
  p_title text,
  p_start_at timestamptz,
  p_end_at timestamptz,
  p_notes text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL,
  p_request_id text DEFAULT NULL
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role public.app_role;
  v_resource public.resources%ROWTYPE;
  v_existing public.bookings%ROWTYPE;
  v_booking public.bookings%ROWTYPE;
  v_cleanup_mins integer;
  v_cleanup_end_at timestamptz;
  v_initial_status public.booking_status;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  IF p_end_at IS NULL OR p_start_at IS NULL OR p_end_at <= p_start_at THEN
    RAISE EXCEPTION 'end_at must be strictly after start_at'
      USING ERRCODE = '22023';
  END IF;

  -- Live role lookup (never trust frontend role claims)
  SELECT tm.role
    INTO v_role
  FROM public.tenant_memberships tm
  JOIN public.tenants t ON t.id = tm.tenant_id
  WHERE tm.tenant_id = p_tenant_id
    AND tm.user_id = v_user_id
    AND tm.status = 'ACTIVE'
    AND t.is_active = true;

  IF v_role IS NULL OR v_role = 'AUDITOR' THEN
    RAISE EXCEPTION 'Caller is not permitted to create bookings in this tenant'
      USING ERRCODE = '42501';
  END IF;

  -- Idempotency replay check for network retries
  IF p_idempotency_key IS NOT NULL AND char_length(btrim(p_idempotency_key)) > 0 THEN
    SELECT *
      INTO v_existing
    FROM public.bookings b
    WHERE b.tenant_id = p_tenant_id
      AND b.booked_by = v_user_id
      AND b.idempotency_key = btrim(p_idempotency_key)
      AND b.series_id IS NULL;

    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  -- Load active resource scoped strictly to tenant
  SELECT *
    INTO v_resource
  FROM public.resources r
  WHERE r.tenant_id = p_tenant_id
    AND r.id = p_resource_id
    AND r.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active resource not found in tenant'
      USING ERRCODE = 'P0002';
  END IF;

  v_cleanup_mins := GREATEST(COALESCE(v_resource.cleanup_minutes, 15), 15);
  v_cleanup_end_at := p_end_at + make_interval(mins => v_cleanup_mins);

  IF v_resource.is_restricted THEN
    v_initial_status := 'PENDING_APPROVAL';
  ELSE
    v_initial_status := 'CONFIRMED';
  END IF;

  -- Final conflict check is enforced atomically by bookings_no_overlap (GiST EXCLUDE).
  -- Concurrent conflicting inserts fail with SQLSTATE 23P01 (exclusion_violation).
  INSERT INTO public.bookings (
    tenant_id,
    office_id,
    resource_id,
    booked_by,
    title,
    notes,
    start_at,
    end_at,
    cleanup_end_at,
    status,
    idempotency_key
  ) VALUES (
    p_tenant_id,
    v_resource.office_id,
    v_resource.id,
    v_user_id,
    btrim(p_title),
    p_notes,
    p_start_at,
    p_end_at,
    v_cleanup_end_at,
    v_initial_status,
    NULLIF(btrim(COALESCE(p_idempotency_key, '')), '')
  )
  RETURNING * INTO v_booking;

  -- Restricted equipment requires Site Manager approval (24-hour expiry)
  IF v_resource.is_restricted THEN
    INSERT INTO public.booking_approvals (
      tenant_id,
      office_id,
      booking_id,
      requested_by,
      status,
      expires_at
    ) VALUES (
      p_tenant_id,
      v_resource.office_id,
      v_booking.id,
      v_user_id,
      'PENDING',
      now() + interval '24 hours'
    );
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id,
    actor_user_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    after_data,
    request_id
  ) VALUES (
    p_tenant_id,
    v_user_id,
    v_role,
    'BOOKING_CREATED',
    'booking',
    v_booking.id,
    to_jsonb(v_booking),
    p_request_id
  );

  INSERT INTO public.notification_outbox (
    tenant_id,
    recipient_user_id,
    channel,
    event_type,
    payload,
    dedupe_key
  ) VALUES (
    p_tenant_id,
    v_user_id,
    'IN_APP',
    CASE WHEN v_resource.is_restricted THEN 'APPROVAL_REQUESTED' ELSE 'BOOKING_CONFIRMED' END,
    jsonb_build_object(
      'bookingId', v_booking.id,
      'resourceId', v_booking.resource_id,
      'status', v_booking.status,
      'startAt', v_booking.start_at,
      'endAt', v_booking.end_at
    ),
    'booking-created:' || v_booking.id::text
  )
  ON CONFLICT (dedupe_key) DO NOTHING;

  RETURN v_booking;
END;
$$;

REVOKE ALL ON FUNCTION public.create_booking_tx(uuid, uuid, text, timestamptz, timestamptz, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_booking_tx(uuid, uuid, text, timestamptz, timestamptz, text, text, text) TO authenticated, service_role;

-- ============================================================================
-- 4. Transactional status transition (approve / reject / cancel / expire)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.transition_booking_status_tx(
  p_tenant_id uuid,
  p_booking_id uuid,
  p_new_status public.booking_status,
  p_reason text DEFAULT NULL,
  p_request_id text DEFAULT NULL
)
RETURNS public.bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role public.app_role;
  v_is_service boolean := (current_user = 'service_role' OR v_user_id IS NULL);
  v_booking public.bookings%ROWTYPE;
  v_updated public.bookings%ROWTYPE;
  v_approval public.booking_approvals%ROWTYPE;
  v_is_office_mgr boolean := false;
BEGIN
  SELECT *
    INTO v_booking
  FROM public.bookings b
  WHERE b.tenant_id = p_tenant_id
    AND b.id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found in tenant'
      USING ERRCODE = 'P0002';
  END IF;

  IF NOT v_is_service THEN
    SELECT tm.role
      INTO v_role
    FROM public.tenant_memberships tm
    JOIN public.tenants t ON t.id = tm.tenant_id
    WHERE tm.tenant_id = p_tenant_id
      AND tm.user_id = v_user_id
      AND tm.status = 'ACTIVE'
      AND t.is_active = true;

    IF v_role IS NULL OR v_role = 'AUDITOR' THEN
      RAISE EXCEPTION 'Caller is not permitted to transition bookings'
        USING ERRCODE = '42501';
    END IF;

    v_is_office_mgr := (
      v_role = 'SITE_MANAGER'
      AND public.is_office_assigned(p_tenant_id, v_booking.office_id)
    );
  END IF;

  -- Authorize transition by target state
  IF p_new_status = 'EXPIRED' THEN
    IF NOT v_is_service THEN
      RAISE EXCEPTION 'Only system worker may mark bookings EXPIRED'
        USING ERRCODE = '42501';
    END IF;
  ELSIF p_new_status IN ('CONFIRMED', 'REJECTED') THEN
    IF NOT v_is_service AND v_role <> 'ADMIN' AND NOT v_is_office_mgr THEN
      RAISE EXCEPTION 'Only an assigned SITE_MANAGER or ADMIN may approve or reject bookings'
        USING ERRCODE = '42501';
    END IF;

    IF p_new_status = 'REJECTED' AND char_length(btrim(COALESCE(p_reason, ''))) = 0 THEN
      RAISE EXCEPTION 'Rejection reason is required'
        USING ERRCODE = '22023';
    END IF;

    SELECT *
      INTO v_approval
    FROM public.booking_approvals ba
    WHERE ba.tenant_id = p_tenant_id
      AND ba.booking_id = v_booking.id
      AND ba.status = 'PENDING'
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'No pending approval found for booking'
        USING ERRCODE = 'P0001';
    END IF;

    IF v_approval.expires_at <= now() THEN
      RAISE EXCEPTION 'Approval request has expired'
        USING ERRCODE = 'P0001';
    END IF;

    UPDATE public.booking_approvals
       SET status = CASE WHEN p_new_status = 'CONFIRMED' THEN 'APPROVED'::public.approval_status ELSE 'REJECTED'::public.approval_status END,
           decided_by = v_user_id,
           decision_reason = NULLIF(btrim(COALESCE(p_reason, '')), ''),
           decided_at = now()
     WHERE id = v_approval.id;
  ELSIF p_new_status = 'CANCELLED' THEN
    IF NOT v_is_service
       AND v_role <> 'ADMIN'
       AND NOT v_is_office_mgr
       AND v_booking.booked_by <> v_user_id THEN
      RAISE EXCEPTION 'Not permitted to cancel another user booking'
        USING ERRCODE = '42501';
    END IF;

    UPDATE public.booking_approvals
       SET status = 'EXPIRED'::public.approval_status,
           decided_by = v_user_id,
           decision_reason = COALESCE(NULLIF(btrim(COALESCE(p_reason, '')), ''), 'Booking cancelled'),
           decided_at = now()
     WHERE tenant_id = p_tenant_id
       AND booking_id = v_booking.id
       AND status = 'PENDING';
  END IF;

  UPDATE public.bookings
     SET status = p_new_status,
         cancelled_at = CASE WHEN p_new_status = 'CANCELLED' THEN now() ELSE cancelled_at END,
         cancelled_by = CASE WHEN p_new_status = 'CANCELLED' THEN v_user_id ELSE cancelled_by END,
         cancellation_reason = CASE WHEN p_new_status = 'CANCELLED' THEN NULLIF(btrim(COALESCE(p_reason, '')), '') ELSE cancellation_reason END
   WHERE id = v_booking.id
   RETURNING * INTO v_updated;

  INSERT INTO public.audit_logs (
    tenant_id,
    actor_user_id,
    actor_role,
    action,
    entity_type,
    entity_id,
    before_data,
    after_data,
    request_id
  ) VALUES (
    p_tenant_id,
    v_user_id,
    v_role,
    'BOOKING_STATUS_' || p_new_status::text,
    'booking',
    v_updated.id,
    to_jsonb(v_booking),
    to_jsonb(v_updated),
    p_request_id
  );

  INSERT INTO public.notification_outbox (
    tenant_id,
    recipient_user_id,
    channel,
    event_type,
    payload,
    dedupe_key
  ) VALUES (
    p_tenant_id,
    v_updated.booked_by,
    'IN_APP',
    'BOOKING_' || p_new_status::text,
    jsonb_build_object(
      'bookingId', v_updated.id,
      'status', v_updated.status,
      'reason', p_reason
    ),
    'booking-status:' || v_updated.id::text || ':' || p_new_status::text
  )
  ON CONFLICT (dedupe_key) DO NOTHING;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.transition_booking_status_tx(uuid, uuid, public.booking_status, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transition_booking_status_tx(uuid, uuid, public.booking_status, text, text) TO authenticated, service_role;

-- Convenience wrapper for cancellation
CREATE OR REPLACE FUNCTION public.cancel_booking_tx(
  p_tenant_id uuid,
  p_booking_id uuid,
  p_reason text DEFAULT NULL,
  p_request_id text DEFAULT NULL
)
RETURNS public.bookings
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.transition_booking_status_tx(
    p_tenant_id,
    p_booking_id,
    'CANCELLED'::public.booking_status,
    p_reason,
    p_request_id
  );
$$;

REVOKE ALL ON FUNCTION public.cancel_booking_tx(uuid, uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_booking_tx(uuid, uuid, text, text) TO authenticated, service_role;

-- ============================================================================
-- 5. Scheduled 24-hour approval expiration worker (releases slots atomically)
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
    SELECT ba.id, ba.tenant_id, ba.booking_id, ba.series_id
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
      tenant_id,
      actor_user_id,
      actor_role,
      action,
      entity_type,
      entity_id,
      after_data
    ) VALUES (
      v_approval.tenant_id,
      NULL,
      NULL,
      'APPROVAL_EXPIRED',
      'booking_approval',
      v_approval.id,
      jsonb_build_object(
        'approvalId', v_approval.id,
        'bookingId', v_approval.booking_id,
        'seriesId', v_approval.series_id
      )
    );

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.expire_pending_approvals(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_pending_approvals(uuid) TO service_role;
