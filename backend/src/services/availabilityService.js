import { AppError } from '../utils/AppError.js';
import {
  computeAvailableIntervals,
  formatInTimeZone,
  mergeIntervals,
} from '../utils/intervals.js';

const MAX_BOOKINGS_RETURNED = 500;
const ACTIVE_STATUSES = ['CONFIRMED', 'PENDING_APPROVAL'];

/**
 * Returns occupied (including cleanup buffer) and available intervals for a resource
 * inside [from, to), formatted in the office's local IANA time zone.
 *
 * Privacy guarantee:
 * - Other employees' private details (title, notes, booked_by, bookingId) are NEVER returned.
 */
export async function getResourceAvailability({
  userClient,
  tenantContext,
  userId,
  resourceId,
  from,
  to,
}) {
  const fromMs = Date.parse(from);
  const toMs = Date.parse(to);

  // 1. Verify resource exists within caller's tenant and read cleanup/office info
  const { data: resource, error: resError } = await userClient
    .from('resources')
    .select('id, tenant_id, office_id, name, type, cleanup_minutes, is_active, is_restricted')
    .eq('tenant_id', tenantContext.tenantId)
    .eq('id', resourceId)
    .maybeSingle();

  if (resError) {
    throw new AppError(500, 'RESOURCE_LOOKUP_FAILED', 'Unable to load resource availability.');
  }
  if (!resource) {
    throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Resource not found.');
  }

  // 2. Load office timezone context
  const { data: office, error: officeError } = await userClient
    .from('offices')
    .select('id, city, timezone')
    .eq('tenant_id', tenantContext.tenantId)
    .eq('id', resource.office_id)
    .maybeSingle();

  if (officeError || !office) {
    throw new AppError(500, 'OFFICE_LOOKUP_FAILED', 'Unable to resolve office time zone.');
  }

  const timeZone = office.timezone;

  // 3. Query only active statuses overlapping [from, to) with hard query cap
  const { data: bookings, error: bookingsError } = await userClient
    .from('bookings')
    .select('id, start_at, end_at, cleanup_end_at, status, booked_by')
    .eq('tenant_id', tenantContext.tenantId)
    .eq('resource_id', resource.id)
    .in('status', ACTIVE_STATUSES)
    .lt('start_at', new Date(toMs).toISOString())
    .gt('cleanup_end_at', new Date(fromMs).toISOString())
    .order('start_at', { ascending: true })
    .limit(MAX_BOOKINGS_RETURNED + 1);

  if (bookingsError) {
    throw new AppError(500, 'AVAILABILITY_QUERY_FAILED', 'Unable to query resource availability.');
  }

  const rows = Array.isArray(bookings) ? bookings : [];
  if (rows.length > MAX_BOOKINGS_RETURNED) {
    throw new AppError(
      422,
      'RESULT_TOO_LARGE',
      'Too many bookings in the requested range. Narrow the from/to window.'
    );
  }

  // Filter strictly in case a stub/query didn't pre-filter status or range
  const activeRows = rows.filter((row) => {
    if (!ACTIVE_STATUSES.includes(row.status)) return false;
    const startMs = Date.parse(row.start_at);
    const cleanupEndMs = Date.parse(row.cleanup_end_at);
    return startMs < toMs && cleanupEndMs > fromMs;
  });

  const occupied = activeRows.map((row) => {
    const startMs = Date.parse(row.start_at);
    const endMs = Date.parse(row.end_at);
    const cleanupEndMs = Date.parse(row.cleanup_end_at);
    const isOwnBooking = Boolean(userId && row.booked_by === userId);

    // Strip all private booking fields for other employees
    const entry = {
      startAt: new Date(startMs).toISOString(),
      endAt: new Date(endMs).toISOString(),
      cleanupEndAt: new Date(cleanupEndMs).toISOString(),
      localStart: formatInTimeZone(startMs, timeZone),
      localEnd: formatInTimeZone(endMs, timeZone),
      localCleanupEnd: formatInTimeZone(cleanupEndMs, timeZone),
      status: row.status,
      isOwnBooking,
    };

    if (isOwnBooking) {
      entry.bookingId = row.id;
    }

    return entry;
  });

  const rawBusyMs = activeRows.map((row) => ({
    startMs: Math.max(fromMs, Date.parse(row.start_at)),
    endMs: Math.min(toMs, Date.parse(row.cleanup_end_at)),
  }));

  const mergedBusy = mergeIntervals(rawBusyMs);
  const available = computeAvailableIntervals(fromMs, toMs, mergedBusy).map((gap) => ({
    startAt: new Date(gap.startMs).toISOString(),
    endAt: new Date(gap.endMs).toISOString(),
    localStart: formatInTimeZone(gap.startMs, timeZone),
    localEnd: formatInTimeZone(gap.endMs, timeZone),
  }));

  return {
    resourceId: resource.id,
    officeId: office.id,
    officeCity: office.city,
    officeTimezone: timeZone,
    cleanupMinutes: Math.max(resource.cleanup_minutes || 15, 15),
    isRestricted: resource.is_restricted,
    window: {
      from: new Date(fromMs).toISOString(),
      to: new Date(toMs).toISOString(),
      localFrom: formatInTimeZone(fromMs, timeZone),
      localTo: formatInTimeZone(toMs, timeZone),
    },
    occupied,
    available,
  };
}
