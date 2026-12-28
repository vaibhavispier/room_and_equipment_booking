-- Migration 0007: Transactional weekly quotas (MEMBER & TEAM_LEAD: 10h/office/local week)
-- and atomic DST-safe recurring reservations (DAILY/WEEKLY, max 12 weeks).
--
-- Quota invariants:
--   - MEMBER and TEAM_LEAD: 10 hours (36,000 seconds) per office per local calendar week.
--   - Local week starts Monday 00:00:00 in the office's IANA timezone.
--   - Cross-week bookings are split across affected local calendar weeks.
--   - Cleanup interval is EXCLUDED from quota duration (only [start_at, end_at) counts).
--   - PENDING_APPROVAL and CONFIRMED count toward quota.
--   - CANCELLED, REJECTED, and EXPIRED are excluded from quota.
--   - Transaction-scoped advisory locks (sorted by week key) prevent concurrent bypasses.
--
-- Recurrence invariants:
--   - DAILY and WEEKLY up to 12-week horizon (84 days inclusive: end_date <= start_date + 83).
--   - Office local clock time preserved across DST transitions.
--   - Spring-forward nonexistent local times are rejected explicitly.
--   - Entire series is created atomically in one transaction (all-or-nothing).

-- ============================================================================
-- 1. Local calendar week & cross-week splitting helpers
-- ============================================================================

CREATE OR REPLACE FUNCTION public.office_local_week_key(
  p_ts timestamptz,
  p_timezone text
)
RETURNS date
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT date_trunc('week', p_ts AT TIME ZONE p_timezone)::date;
$$;

CREATE OR REPLACE FUNCTION public.split_booking_into_local_weeks(
  p_start_at timestamptz,
  p_end_at timestamptz,
  p_timezone text
)
RETURNS TABLE (
  week_start_date date,
  week_start_utc timestamptz,
  week_end_utc timestamptz,
  overlap_seconds numeric
)
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  WITH bounds AS (
    SELECT
      date_trunc('week', p_start_at AT TIME ZONE p_timezone)::date AS first_week,
      date_trunc('week', (p_end_at - interval '1 microsecond') AT TIME ZONE p_timezone)::date AS last_week
  ),
  weeks AS (
    SELECT gs::date AS wk_date
    FROM bounds b
    CROSS JOIN generate_series(b.first_week, b.last_week, interval '7 days') AS gs
  ),
  slices AS (
    SELECT
      w.wk_date,
      (w.wk_date::timestamp AT TIME ZONE p_timezone) AS wk_start_utc,
      ((w.wk_date + 7)::timestamp AT TIME ZONE p_timezone) AS wk_end_utc
    FROM weeks w
  )
  SELECT
    s.wk_date AS week_start_date,
    s.wk_start_utc AS week_start_utc,
    s.wk_end_utc AS week_end_utc,
    GREATEST(
      0,
      EXTRACT(EPOCH FROM (LEAST(p_end_at, s.wk_end_utc) - GREATEST(p_start_at, s.wk_start_utc)))
    )::numeric AS overlap_seconds
  FROM slices s
  WHERE LEAST(p_end_at, s.wk_end_utc) > GREATEST(p_start_at, s.wk_start_utc)
  ORDER BY s.wk_date;
$$;

-- ============================================================================
-- 2. Sorted transaction-scoped advisory locks for quota serialization
-- ============================================================================

CREATE OR REPLACE FUNCTION public.acquire_quota_locks(
  p_tenant_id uuid,
  p_user_id uuid,
  p_office_id uuid,
  p_week_keys date[]
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_week date;
BEGIN
  IF p_week_keys IS NULL OR cardinality(p_week_keys) = 0 THEN
    RETURN;
  END IF;

  -- Acquire locks in strictly ascending order to prevent deadlocks on multi-week series
  FOR v_week IN
    SELECT DISTINCT wk
    FROM unnest(p_week_keys) AS wk
    WHERE wk IS NOT NULL
    ORDER BY wk ASC
  LOOP
    PERFORM pg_advisory_xact_lock(
      hashtextextended(
        p_tenant_id::text || ':' || p_user_id::text || ':' || p_office_id::text || ':' || v_week::text,
        0
      )
    );
  END LOOP;
END;
$$;

-- ============================================================================
-- 3. Weekly quota checker (10 hours = 36,000s for MEMBER and TEAM_LEAD)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.check_weekly_quota(
  p_tenant_id uuid,
  p_user_id uuid,
  p_office_id uuid,
  p_role public.app_role,
  p_timezone text,
  p_candidate_ranges tstzrange[]
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit_seconds constant numeric := 36000; -- 10 hours per office per local calendar week
  v_week_keys date[];
  v_rec record;
BEGIN
  -- Default 10h quota applies to MEMBER and TEAM_LEAD
  IF p_role NOT IN ('MEMBER', 'TEAM_LEAD') THEN
    RETURN;
  END IF;

  IF p_candidate_ranges IS NULL OR cardinality(p_candidate_ranges) = 0 THEN
    RETURN;
  END IF;

  SELECT ARRAY(
    SELECT DISTINCT sp.week_start_date
    FROM unnest(p_candidate_ranges) AS r
    CROSS JOIN LATERAL public.split_booking_into_local_weeks(lower(r), upper(r), p_timezone) AS sp
    ORDER BY sp.week_start_date ASC
  )
  INTO v_week_keys;

  PERFORM public.acquire_quota_locks(p_tenant_id, p_user_id, p_office_id, v_week_keys);

  FOR v_rec IN
    WITH candidate_by_week AS (
      SELECT
        sp.week_start_date,
        sp.week_start_utc,
        sp.week_end_utc,
        SUM(sp.overlap_seconds) AS candidate_seconds
      FROM unnest(p_candidate_ranges) AS r
      CROSS JOIN LATERAL public.split_booking_into_local_weeks(lower(r), upper(r), p_timezone) AS sp
      GROUP BY sp.week_start_date, sp.week_start_utc, sp.week_end_utc
    ),
    existing_by_week AS (
      SELECT
        cw.week_start_date,
        COALESCE(
          SUM(
            GREATEST(
              0,
              EXTRACT(
                EPOCH FROM (LEAST(b.end_at, cw.week_end_utc) - GREATEST(b.start_at, cw.week_start_utc))
              )
            )::numeric
          ),
          0
        ) AS existing_seconds
      FROM candidate_by_week cw
      LEFT JOIN public.bookings b
        ON b.tenant_id = p_tenant_id
       AND b.booked_by = p_user_id
       AND b.office_id = p_office_id
       AND b.status IN ('CONFIRMED', 'PENDING_APPROVAL')
       AND b.start_at < cw.week_end_utc
       AND b.end_at > cw.week_start_utc
      GROUP BY cw.week_start_date
    )
    SELECT
      cw.week_start_date,
      cw.candidate_seconds,
      ew.existing_seconds,
      (cw.candidate_seconds + ew.existing_seconds) AS total_seconds
    FROM candidate_by_week cw
    JOIN existing_by_week ew ON ew.week_start_date = cw.week_start_date
    WHERE (cw.candidate_seconds + ew.existing_seconds) > v_limit_seconds
    ORDER BY cw.week_start_date ASC
    LIMIT 1
  LOOP
    RAISE EXCEPTION
      'Weekly quota exceeded for week starting % in % (limit: 10h, existing: %h, requested: %h, total: %h)',
      v_rec.week_start_date,
      p_timezone,
      round(v_rec.existing_seconds / 3600.0, 2),
      round(v_rec.candidate_seconds / 3600.0, 2),
      round(v_rec.total_seconds / 3600.0, 2)
      USING ERRCODE = 'P0001';
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.check_weekly_quota(uuid, uuid, uuid, public.app_role, text, tstzrange[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_weekly_quota(uuid, uuid, uuid, public.app_role, text, tstzrange[]) TO authenticated, service_role;

-- Read-only quota summary helper (excludes cleanup interval)
CREATE OR REPLACE FUNCTION public.get_weekly_quota_usage(
  p_tenant_id uuid,
  p_office_id uuid,
  p_local_date date
)
RETURNS TABLE (
  week_start_date date,
  timezone text,
  confirmed_seconds numeric,
  pending_seconds numeric,
  used_seconds numeric,
  limit_seconds numeric,
  remaining_seconds numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role public.app_role;
  v_tz text;
  v_wk_start date;
  v_wk_start_utc timestamptz;
  v_wk_end_utc timestamptz;
  v_limit numeric;
  v_confirmed numeric := 0;
  v_pending numeric := 0;
BEGIN
  SELECT tm.role
    INTO v_role
  FROM public.tenant_memberships tm
  JOIN public.tenants t ON t.id = tm.tenant_id
  WHERE tm.tenant_id = p_tenant_id
    AND tm.user_id = v_user_id
    AND tm.status = 'ACTIVE'
    AND t.is_active = true;

  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Active membership required' USING ERRCODE = '42501';
  END IF;

  SELECT o.timezone
    INTO v_tz
  FROM public.offices o
  WHERE o.tenant_id = p_tenant_id
    AND o.id = p_office_id;

  IF v_tz IS NULL THEN
    RAISE EXCEPTION 'Office not found in tenant' USING ERRCODE = 'P0002';
  END IF;

  v_wk_start := date_trunc('week', p_local_date::timestamp)::date;
  v_wk_start_utc := v_wk_start::timestamp AT TIME ZONE v_tz;
  v_wk_end_utc := (v_wk_start + 7)::timestamp AT TIME ZONE v_tz;
  v_limit := CASE WHEN v_role IN ('MEMBER', 'TEAM_LEAD') THEN 36000 ELSE NULL END;

  SELECT
    COALESCE(SUM(CASE WHEN b.status = 'CONFIRMED' THEN GREATEST(0, EXTRACT(EPOCH FROM (LEAST(b.end_at, v_wk_end_utc) - GREATEST(b.start_at, v_wk_start_utc))))::numeric ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN b.status = 'PENDING_APPROVAL' THEN GREATEST(0, EXTRACT(EPOCH FROM (LEAST(b.end_at, v_wk_end_utc) - GREATEST(b.start_at, v_wk_start_utc))))::numeric ELSE 0 END), 0)
    INTO v_confirmed, v_pending
  FROM public.bookings b
  WHERE b.tenant_id = p_tenant_id
    AND b.booked_by = v_user_id
    AND b.office_id = p_office_id
    AND b.status IN ('CONFIRMED', 'PENDING_APPROVAL')
    AND b.start_at < v_wk_end_utc
    AND b.end_at > v_wk_start_utc;

  RETURN QUERY
  SELECT
    v_wk_start,
    v_tz,
    v_confirmed,
    v_pending,
    (v_confirmed + v_pending),
    v_limit,
    CASE WHEN v_limit IS NULL THEN NULL ELSE GREATEST(0, v_limit - (v_confirmed + v_pending)) END;
END;
$$;

REVOKE ALL ON FUNCTION public.get_weekly_quota_usage(uuid, uuid, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_weekly_quota_usage(uuid, uuid, date) TO authenticated, service_role;

-- ============================================================================
-- 4. Update single-booking RPC to enforce transactional weekly quota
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
  v_office_tz text;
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

  SELECT r.*, o.timezone AS office_tz
    INTO v_resource
  FROM public.resources r
  JOIN public.offices o
    ON o.tenant_id = r.tenant_id
   AND o.id = r.office_id
  WHERE r.tenant_id = p_tenant_id
    AND r.id = p_resource_id
    AND r.is_active = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active resource not found in tenant'
      USING ERRCODE = 'P0002';
  END IF;

  SELECT o.timezone INTO v_office_tz
  FROM public.offices o
  WHERE o.tenant_id = p_tenant_id
    AND o.id = v_resource.office_id;

  -- Enforce 10-hour weekly quota atomically (excludes cleanup time; locks sorted local weeks)
  PERFORM public.check_weekly_quota(
    p_tenant_id,
    v_user_id,
    v_resource.office_id,
    v_role,
    v_office_tz,
    ARRAY[tstzrange(p_start_at, p_end_at, '[)')]
  );

  v_cleanup_mins := GREATEST(COALESCE(v_resource.cleanup_minutes, 15), 15);
  v_cleanup_end_at := p_end_at + make_interval(mins => v_cleanup_mins);

  v_initial_status := CASE WHEN v_resource.is_restricted THEN 'PENDING_APPROVAL' ELSE 'CONFIRMED' END;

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
-- 5. Atomic DST-safe recurring booking creation (DAILY/WEEKLY, max 12 weeks)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.create_recurring_booking_tx(
  p_tenant_id uuid,
  p_resource_id uuid,
  p_title text,
  p_frequency public.recurrence_frequency,
  p_interval_count integer,
  p_days_of_week integer[],
  p_local_start_date date,
  p_local_end_date date,
  p_local_start_time time,
  p_local_end_time time,
  p_notes text DEFAULT NULL,
  p_request_id text DEFAULT NULL
)
RETURNS public.booking_series
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role public.app_role;
  v_resource public.resources%ROWTYPE;
  v_office_tz text;
  v_series public.booking_series%ROWTYPE;
  v_date date;
  v_iso_dow integer;
  v_weeks_diff integer;
  v_days_diff integer;
  v_start_local timestamp;
  v_end_local timestamp;
  v_start_utc timestamptz;
  v_end_utc timestamptz;
  v_cleanup_mins integer;
  v_initial_status public.booking_status;
  v_ranges tstzrange[] := ARRAY[]::tstzrange[];
  v_occ record;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required'
      USING ERRCODE = '42501';
  END IF;

  SELECT tm.role
    INTO v_role
  FROM public.tenant_memberships tm
  JOIN public.tenants t ON t.id = tm.tenant_id
  WHERE tm.tenant_id = p_tenant_id
    AND tm.user_id = v_user_id
    AND tm.status = 'ACTIVE'
    AND t.is_active = true;

  IF v_role IS NULL OR v_role = 'AUDITOR' THEN
    RAISE EXCEPTION 'Caller is not permitted to create recurring bookings'
      USING ERRCODE = '42501';
  END IF;

  IF p_local_start_date IS NULL OR p_local_end_date IS NULL OR p_local_end_date < p_local_start_date THEN
    RAISE EXCEPTION 'Invalid recurrence date range'
      USING ERRCODE = '22023';
  END IF;

  IF p_local_end_date > p_local_start_date + 83 THEN
    RAISE EXCEPTION 'Recurring series cannot exceed 12 weeks (84 days inclusive)'
      USING ERRCODE = '22023';
  END IF;

  IF p_local_end_time <= p_local_start_time THEN
    RAISE EXCEPTION 'local_end_time must be strictly after local_start_time'
      USING ERRCODE = '22023';
  END IF;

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

  SELECT o.timezone
    INTO v_office_tz
  FROM public.offices o
  WHERE o.tenant_id = p_tenant_id
    AND o.id = v_resource.office_id;

  -- Build all occurrence timestamps in the office local timezone (preserving local clock time)
  FOR v_date IN
    SELECT gs::date
    FROM generate_series(p_local_start_date, p_local_end_date, interval '1 day') AS gs
  LOOP
    IF p_frequency = 'DAILY' THEN
      v_days_diff := v_date - p_local_start_date;
      CONTINUE WHEN (v_days_diff % p_interval_count) <> 0;
    ELSIF p_frequency = 'WEEKLY' THEN
      v_iso_dow := EXTRACT(ISODOW FROM v_date)::integer;
      v_weeks_diff := ((date_trunc('week', v_date::timestamp)::date - date_trunc('week', p_local_start_date::timestamp)::date) / 7);
      CONTINUE WHEN (v_weeks_diff % p_interval_count) <> 0;
      CONTINUE WHEN NOT (v_iso_dow = ANY(p_days_of_week));
    END IF;

    v_start_local := v_date + p_local_start_time;
    v_end_local := v_date + p_local_end_time;

    v_start_utc := v_start_local AT TIME ZONE v_office_tz;
    v_end_utc := v_end_local AT TIME ZONE v_office_tz;

    -- Detect spring-forward nonexistent local wall-clock times (round-trip mismatch)
    IF (v_start_utc AT TIME ZONE v_office_tz) <> v_start_local THEN
      RAISE EXCEPTION 'Nonexistent local start time % in timezone % due to DST transition',
        v_start_local, v_office_tz
        USING ERRCODE = '22007';
    END IF;

    IF (v_end_utc AT TIME ZONE v_office_tz) <> v_end_local THEN
      RAISE EXCEPTION 'Nonexistent local end time % in timezone % due to DST transition',
        v_end_local, v_office_tz
        USING ERRCODE = '22007';
    END IF;

    v_ranges := array_append(v_ranges, tstzrange(v_start_utc, v_end_utc, '[)'));
  END LOOP;

  IF cardinality(v_ranges) = 0 THEN
    RAISE EXCEPTION 'Recurrence rule produced zero occurrences'
      USING ERRCODE = '22023';
  END IF;

  -- Enforce 10-hour weekly quota across ALL occurrences atomically (locks sorted local weeks)
  PERFORM public.check_weekly_quota(
    p_tenant_id,
    v_user_id,
    v_resource.office_id,
    v_role,
    v_office_tz,
    v_ranges
  );

  INSERT INTO public.booking_series (
    tenant_id,
    office_id,
    resource_id,
    created_by,
    title,
    notes,
    frequency,
    interval_count,
    days_of_week,
    timezone,
    local_start_date,
    local_end_date,
    local_start_time,
    local_end_time
  ) VALUES (
    p_tenant_id,
    v_resource.office_id,
    v_resource.id,
    v_user_id,
    btrim(p_title),
    p_notes,
    p_frequency,
    p_interval_count,
    CASE WHEN p_frequency = 'WEEKLY' THEN p_days_of_week ELSE NULL END,
    v_office_tz,
    p_local_start_date,
    p_local_end_date,
    p_local_start_time,
    p_local_end_time
  )
  RETURNING * INTO v_series;

  v_cleanup_mins := GREATEST(COALESCE(v_resource.cleanup_minutes, 15), 15);
  v_initial_status := CASE WHEN v_resource.is_restricted THEN 'PENDING_APPROVAL' ELSE 'CONFIRMED' END;

  -- Atomic insert of every occurrence; any GiST 23P01 overlap rolls back the entire series
  FOR v_occ IN
    SELECT lower(r) AS occ_start, upper(r) AS occ_end
    FROM unnest(v_ranges) AS r
    ORDER BY lower(r) ASC
  LOOP
    INSERT INTO public.bookings (
      tenant_id,
      office_id,
      resource_id,
      series_id,
      booked_by,
      title,
      notes,
      start_at,
      end_at,
      cleanup_end_at,
      status
    ) VALUES (
      p_tenant_id,
      v_resource.office_id,
      v_resource.id,
      v_series.id,
      v_user_id,
      btrim(p_title),
      p_notes,
      v_occ.occ_start,
      v_occ.occ_end,
      v_occ.occ_end + make_interval(mins => v_cleanup_mins),
      v_initial_status
    );
  END LOOP;

  -- One approval record per restricted series (24-hour expiry)
  IF v_resource.is_restricted THEN
    INSERT INTO public.booking_approvals (
      tenant_id,
      office_id,
      series_id,
      requested_by,
      status,
      expires_at
    ) VALUES (
      p_tenant_id,
      v_resource.office_id,
      v_series.id,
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
    'BOOKING_SERIES_CREATED',
    'booking_series',
    v_series.id,
    jsonb_build_object(
      'series', to_jsonb(v_series),
      'occurrenceCount', cardinality(v_ranges)
    ),
    p_request_id
  );

  RETURN v_series;
END;
$$;

REVOKE ALL ON FUNCTION public.create_recurring_booking_tx(
  uuid, uuid, text, public.recurrence_frequency, integer, integer[], date, date, time, time, text, text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_recurring_booking_tx(
  uuid, uuid, text, public.recurrence_frequency, integer, integer[], date, date, time, time, text, text
) TO authenticated, service_role;
