import { ROLES } from '../config/permissions.js';
import { AppError } from '../utils/AppError.js';
import { mapBookingDbError } from '../utils/pgErrorMapper.js';
import { expandRecurrenceSeries } from '../utils/recurrence.js';

const SERIES_COLUMNS =
  'id, tenant_id, office_id, resource_id, created_by, title, notes, frequency, interval_count, days_of_week, timezone, local_start_date, local_end_date, local_start_time, local_end_time, created_at, updated_at';

const OCCURRENCE_COLUMNS =
  'id, start_at, end_at, cleanup_end_at, status, title, cancelled_at';

function mapSeriesRow(row) {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    officeId: row.office_id,
    resourceId: row.resource_id,
    createdBy: row.created_by,
    title: row.title,
    notes: row.notes || null,
    frequency: row.frequency,
    intervalCount: row.interval_count,
    daysOfWeek: row.days_of_week || null,
    timezone: row.timezone,
    localStartDate: row.local_start_date,
    localEndDate: row.local_end_date,
    localStartTime: row.local_start_time,
    localEndTime: row.local_end_time,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function canViewSeries(series, tenantContext, userId) {
  if (series.created_by === userId) return true;
  if (tenantContext.role === ROLES.ADMIN || tenantContext.role === ROLES.AUDITOR) {
    return true;
  }
  if (
    tenantContext.role === ROLES.SITE_MANAGER &&
    (tenantContext.assignedOfficeIds || []).includes(series.office_id)
  ) {
    return true;
  }
  return false;
}

/**
 * Atomically creates a recurring booking series (DAILY/WEEKLY, max 12 weeks).
 *
 * 1. Resolves resource and office IANA time zone.
 * 2. Pre-expands all occurrences preserving office local wall-clock time
 *    (rejecting nonexistent spring-forward times and deterministically choosing
 *     earliest UTC on ambiguous fall-back times).
 * 3. Delegates atomic creation (sorted quota advisory locks + GiST exclusion
 *    constraint across every occurrence + audit log) to create_recurring_booking_tx().
 */
export async function createBookingSeries({
  userClient,
  tenantContext,
  payload,
  requestId = null,
}) {
  const { data: resource, error: resError } = await userClient
    .from('resources')
    .select('id, office_id, is_active, is_restricted, cleanup_minutes')
    .eq('tenant_id', tenantContext.tenantId)
    .eq('id', payload.resourceId)
    .maybeSingle();

  if (resError) {
    throw mapBookingDbError(resError);
  }
  if (!resource || !resource.is_active) {
    throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Active resource not found in your organization.');
  }

  const { data: office, error: officeError } = await userClient
    .from('offices')
    .select('id, timezone')
    .eq('tenant_id', tenantContext.tenantId)
    .eq('id', resource.office_id)
    .maybeSingle();

  if (officeError || !office) {
    throw new AppError(500, 'OFFICE_LOOKUP_FAILED', 'Unable to resolve office time zone.');
  }

  // Generate and DST-validate all occurrences BEFORE database commit
  const plannedOccurrences = expandRecurrenceSeries({
    frequency: payload.frequency,
    intervalCount: payload.intervalCount,
    daysOfWeek: payload.frequency === 'WEEKLY' ? payload.daysOfWeek : null,
    localStartDate: payload.localStartDate,
    localEndDate: payload.localEndDate,
    localStartTime: payload.localStartTime,
    localEndTime: payload.localEndTime,
    timeZone: office.timezone,
  });

  // Deduplicate daysOfWeek sorted ascending
  const normalizedDays =
    payload.frequency === 'WEEKLY'
      ? [...new Set(payload.daysOfWeek)].sort((a, b) => a - b)
      : null;

  const { data, error } = await userClient.rpc('create_recurring_booking_tx', {
    p_tenant_id: tenantContext.tenantId,
    p_resource_id: payload.resourceId,
    p_title: payload.title,
    p_frequency: payload.frequency,
    p_interval_count: payload.intervalCount,
    p_days_of_week: normalizedDays,
    p_local_start_date: payload.localStartDate,
    p_local_end_date: payload.localEndDate,
    p_local_start_time: payload.localStartTime,
    p_local_end_time: payload.localEndTime,
    p_notes: payload.notes ?? null,
    p_request_id: requestId || null,
  });

  if (error) {
    throw mapBookingDbError(error);
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    throw new AppError(500, 'SERIES_CREATE_FAILED', 'Recurring series creation returned no record.');
  }

  return {
    ...mapSeriesRow(row),
    occurrenceCount: plannedOccurrences.length,
    ambiguousResolution: 'EARLIEST_UTC',
    occurrences: plannedOccurrences,
  };
}

export async function getBookingSeriesById({
  userClient,
  tenantContext,
  userId,
  seriesId,
}) {
  const { data: series, error: seriesError } = await userClient
    .from('booking_series')
    .select(SERIES_COLUMNS)
    .eq('tenant_id', tenantContext.tenantId)
    .eq('id', seriesId)
    .maybeSingle();

  if (seriesError) {
    throw mapBookingDbError(seriesError);
  }
  if (!series) {
    throw new AppError(404, 'SERIES_NOT_FOUND', 'Booking series not found.');
  }
  if (!canViewSeries(series, tenantContext, userId)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to view this booking series.');
  }

  const { data: bookings, error: bookingsError } = await userClient
    .from('bookings')
    .select(OCCURRENCE_COLUMNS)
    .eq('tenant_id', tenantContext.tenantId)
    .eq('series_id', seriesId)
    .order('start_at', { ascending: true });

  if (bookingsError) {
    throw mapBookingDbError(bookingsError);
  }

  return {
    ...mapSeriesRow(series),
    occurrences: (bookings || []).map((b) => ({
      id: b.id,
      title: b.title,
      startAt: b.start_at,
      endAt: b.end_at,
      cleanupEndAt: b.cleanup_end_at,
      status: b.status,
      cancelledAt: b.cancelled_at || null,
    })),
  };
}
