-- Migration 0003: Resources, booking series, bookings, approvals, audit logs, and notification outbox
-- Note: RLS policies are intentionally deferred to a subsequent milestone.

-- 9. resources (rooms and equipment)
CREATE TABLE resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  office_id uuid NOT NULL,
  type resource_type NOT NULL,
  code text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{2,32}$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 150),
  description text NULL,
  capacity integer NULL CHECK (capacity IS NULL OR capacity > 0),
  is_restricted boolean NOT NULL DEFAULT false,
  cleanup_minutes integer NOT NULL DEFAULT 15 CHECK (cleanup_minutes >= 15),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_resources_tenant_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_resources_tenant_office_id UNIQUE (tenant_id, office_id, id),
  CONSTRAINT uq_resources_tenant_office_code UNIQUE (tenant_id, office_id, code),
  CONSTRAINT fk_resources_tenant_office
    FOREIGN KEY (tenant_id, office_id)
    REFERENCES offices(tenant_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX idx_resources_tenant_office_type_active
  ON resources (tenant_id, office_id, type, is_active);

CREATE TRIGGER trg_resources_updated_at
  BEFORE UPDATE ON resources
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 10. booking_series (daily/weekly recurrence metadata, max 12 weeks in office local time)
CREATE TABLE booking_series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  office_id uuid NOT NULL,
  resource_id uuid NOT NULL,
  created_by uuid NOT NULL REFERENCES user_profiles(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 150),
  notes text NULL,
  frequency recurrence_frequency NOT NULL,
  interval_count integer NOT NULL DEFAULT 1 CHECK (interval_count >= 1 AND interval_count <= 12),
  days_of_week integer[] NULL,
  timezone text NOT NULL,
  local_start_date date NOT NULL,
  local_end_date date NOT NULL,
  local_start_time time NOT NULL,
  local_end_time time NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_booking_series_tenant_id UNIQUE (tenant_id, id),
  CONSTRAINT chk_booking_series_date_range
    CHECK (local_end_date >= local_start_date AND local_end_date <= local_start_date + 83),
  CONSTRAINT chk_booking_series_time_range
    CHECK (local_end_time > local_start_time),
  CONSTRAINT chk_booking_series_days_of_week
    CHECK (
      (frequency = 'DAILY' AND days_of_week IS NULL)
      OR (
        frequency = 'WEEKLY'
        AND days_of_week IS NOT NULL
        AND cardinality(days_of_week) >= 1
        AND days_of_week <@ ARRAY[1, 2, 3, 4, 5, 6, 7]
      )
    ),
  CONSTRAINT fk_booking_series_resource
    FOREIGN KEY (tenant_id, office_id, resource_id)
    REFERENCES resources(tenant_id, office_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX idx_booking_series_tenant_resource
  ON booking_series (tenant_id, resource_id, local_start_date);

CREATE TRIGGER trg_booking_series_validate_tz
  BEFORE INSERT OR UPDATE OF timezone ON booking_series
  FOR EACH ROW
  EXECUTE FUNCTION validate_iana_timezone();

CREATE TRIGGER trg_booking_series_updated_at
  BEFORE UPDATE ON booking_series
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 11. bookings (with 15-minute cleanup interval and GiST exclusion constraint)
CREATE TABLE bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  office_id uuid NOT NULL,
  resource_id uuid NOT NULL,
  series_id uuid NULL,
  booked_by uuid NOT NULL REFERENCES user_profiles(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 150),
  notes text NULL,
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  cleanup_end_at timestamptz NOT NULL,
  occupied_range tstzrange GENERATED ALWAYS AS (tstzrange(start_at, cleanup_end_at, '[)')) STORED,
  status booking_status NOT NULL,
  idempotency_key text NULL,
  cancelled_at timestamptz NULL,
  cancelled_by uuid NULL REFERENCES user_profiles(id) ON DELETE RESTRICT,
  cancellation_reason text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_bookings_tenant_id UNIQUE (tenant_id, id),
  CONSTRAINT chk_bookings_end_after_start
    CHECK (end_at > start_at),
  CONSTRAINT chk_bookings_cleanup_min_15m
    CHECK (cleanup_end_at >= end_at + interval '15 minutes'),
  CONSTRAINT chk_bookings_cancelled_metadata
    CHECK (
      (status = 'CANCELLED' AND cancelled_at IS NOT NULL)
      OR (status <> 'CANCELLED')
    ),
  CONSTRAINT fk_bookings_resource
    FOREIGN KEY (tenant_id, office_id, resource_id)
    REFERENCES resources(tenant_id, office_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_bookings_series
    FOREIGN KEY (tenant_id, series_id)
    REFERENCES booking_series(tenant_id, id)
    ON DELETE SET NULL,
  CONSTRAINT bookings_no_overlap
    EXCLUDE USING gist (
      resource_id WITH =,
      occupied_range WITH &&
    )
    WHERE (status IN ('CONFIRMED', 'PENDING_APPROVAL'))
);

CREATE INDEX idx_bookings_tenant_office_start
  ON bookings (tenant_id, office_id, start_at);

CREATE INDEX idx_bookings_tenant_user_office_status_start
  ON bookings (tenant_id, booked_by, office_id, status, start_at);

CREATE INDEX idx_bookings_tenant_series
  ON bookings (tenant_id, series_id)
  WHERE series_id IS NOT NULL;

CREATE UNIQUE INDEX idx_bookings_idempotency_single
  ON bookings (tenant_id, booked_by, idempotency_key)
  WHERE idempotency_key IS NOT NULL AND series_id IS NULL;

CREATE TRIGGER trg_bookings_updated_at
  BEFORE UPDATE ON bookings
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 12. booking_approvals (24-hour expiry for restricted equipment)
CREATE TABLE booking_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  office_id uuid NOT NULL,
  booking_id uuid NULL,
  series_id uuid NULL,
  requested_by uuid NOT NULL REFERENCES user_profiles(id) ON DELETE RESTRICT,
  status approval_status NOT NULL DEFAULT 'PENDING',
  decided_by uuid NULL REFERENCES user_profiles(id) ON DELETE RESTRICT,
  decision_reason text NULL,
  decided_at timestamptz NULL,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_booking_approvals_target_xor
    CHECK (((booking_id IS NOT NULL)::int + (series_id IS NOT NULL)::int) = 1),
  CONSTRAINT chk_booking_approvals_expiry
    CHECK (expires_at > created_at),
  CONSTRAINT chk_booking_approvals_decision_state
    CHECK (
      (status = 'PENDING' AND decided_at IS NULL AND decided_by IS NULL)
      OR (status <> 'PENDING' AND decided_at IS NOT NULL)
    ),
  CONSTRAINT fk_booking_approvals_office
    FOREIGN KEY (tenant_id, office_id)
    REFERENCES offices(tenant_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT fk_booking_approvals_booking
    FOREIGN KEY (tenant_id, booking_id)
    REFERENCES bookings(tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT fk_booking_approvals_series
    FOREIGN KEY (tenant_id, series_id)
    REFERENCES booking_series(tenant_id, id)
    ON DELETE CASCADE
);

CREATE INDEX idx_booking_approvals_pending_queue
  ON booking_approvals (tenant_id, office_id, expires_at)
  WHERE status = 'PENDING';

CREATE UNIQUE INDEX idx_booking_approvals_unique_booking
  ON booking_approvals (booking_id)
  WHERE booking_id IS NOT NULL;

CREATE UNIQUE INDEX idx_booking_approvals_unique_series
  ON booking_approvals (series_id)
  WHERE series_id IS NOT NULL;

CREATE TRIGGER trg_booking_approvals_updated_at
  BEFORE UPDATE ON booking_approvals
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- 13. audit_logs (append-only)
CREATE TABLE audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  actor_user_id uuid NULL REFERENCES user_profiles(id) ON DELETE SET NULL,
  actor_role app_role NULL,
  action text NOT NULL CHECK (char_length(btrim(action)) >= 2),
  entity_type text NOT NULL CHECK (char_length(btrim(entity_type)) >= 2),
  entity_id uuid NULL,
  before_data jsonb NULL,
  after_data jsonb NULL,
  request_id text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_tenant_created
  ON audit_logs (tenant_id, created_at DESC);

CREATE INDEX idx_audit_logs_tenant_entity
  ON audit_logs (tenant_id, entity_type, entity_id);

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only; % is not permitted', TG_OP
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_log_mutation();

-- 14. notification_outbox (transactional outbox for in-app/email delivery)
CREATE TABLE notification_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  recipient_user_id uuid NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('IN_APP', 'EMAIL')),
  event_type text NOT NULL CHECK (char_length(btrim(event_type)) >= 2),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status notification_status NOT NULL DEFAULT 'PENDING',
  dedupe_key text NULL UNIQUE,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz NULL,
  last_error text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_notification_outbox_pending
  ON notification_outbox (status, next_attempt_at)
  WHERE status IN ('PENDING', 'FAILED');

CREATE INDEX idx_notification_outbox_tenant_recipient
  ON notification_outbox (tenant_id, recipient_user_id, created_at DESC);

CREATE TRIGGER trg_notification_outbox_updated_at
  BEFORE UPDATE ON notification_outbox
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
