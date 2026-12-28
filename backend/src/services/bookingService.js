import { ROLES } from '../config/permissions.js';
import { AppError } from '../utils/AppError.js';
import { mapBookingDbError } from '../utils/pgErrorMapper.js';

const BOOKING_COLUMNS =
  'id, tenant_id, office_id, resource_id, series_id, booked_by, title, notes, start_at, end_at, cleanup_end_at, status, idempotency_key, cancelled_at, cancelled_by, cancellation_reason, created_at, updated_at';

function mapBookingRow(row) {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    officeId: row.office_id,
    resourceId: row.resource_id,
    seriesId: row.series_id || null,
    bookedBy: row.booked_by,
    title: row.title,
    notes: row.notes || null,
    startAt: row.start_at,
    endAt: row.end_at,
    cleanupEndAt: row.cleanup_end_at,
    status: row.status,
    cancelledAt: row.cancelled_at || null,
    cancelledBy: row.cancelled_by || null,
    cancellationReason: row.cancellation_reason || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function canViewBooking(booking, tenantContext, userId) {
  if (booking.booked_by === userId) return true;
  if (tenantContext.role === ROLES.ADMIN || tenantContext.role === ROLES.AUDITOR) {
    return true;
  }
  if (
    tenantContext.role === ROLES.SITE_MANAGER &&
    (tenantContext.assignedOfficeIds || []).includes(booking.office_id)
  ) {
    return true;
  }
  return false;
}

/**
 * Creates a one-time booking exclusively via PostgreSQL transactional RPC create_booking_tx().
 * No application-only locking is used — GiST exclusion constraint and sorted advisory locks
 * in PostgreSQL are the sole authority.
 */
export async function createBooking({
  userClient,
  tenantContext,
  payload,
  idempotencyKey = null,
  requestId = null,
}) {
  const { data, error } = await userClient.rpc('create_booking_tx', {
    p_tenant_id: tenantContext.tenantId,
    p_resource_id: payload.resourceId,
    p_title: payload.title,
    p_start_at: payload.startAt,
    p_end_at: payload.endAt,
    p_notes: payload.notes ?? null,
    p_idempotency_key: idempotencyKey || null,
    p_request_id: requestId || null,
  });

  if (error) {
    throw mapBookingDbError(error);
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    throw new AppError(500, 'BOOKING_CREATE_FAILED', 'Booking creation returned no record.');
  }

  return mapBookingRow(row);
}

export async function listMyBookings({
  userClient,
  tenantContext,
  userId,
  filters = {},
}) {
  let query = userClient
    .from('bookings')
    .select(BOOKING_COLUMNS)
    .eq('tenant_id', tenantContext.tenantId)
    .eq('booked_by', userId);

  if (filters.officeId) query = query.eq('office_id', filters.officeId);
  if (filters.status) query = query.eq('status', filters.status);
  if (filters.from) query = query.gte('end_at', filters.from);
  if (filters.to) query = query.lte('start_at', filters.to);

  const { data, error } = await query.order('start_at', { ascending: false }).limit(200);
  if (error) {
    throw mapBookingDbError(error);
  }

  return (data || []).map(mapBookingRow);
}

export async function listTeamBookings({
  userClient,
  tenantContext,
  filters = {},
}) {
  let query = userClient
    .from('bookings')
    .select(BOOKING_COLUMNS)
    .eq('tenant_id', tenantContext.tenantId);

  if (tenantContext.role === ROLES.TEAM_LEAD) {
    const teamIds =
      (tenantContext.leadTeamIds || []).length > 0
        ? tenantContext.leadTeamIds
        : tenantContext.assignedTeamIds || [];

    if (teamIds.length === 0) {
      return [];
    }

    const { data: teamMembers, error: teamErr } = await userClient
      .from('membership_teams')
      .select('membership_id')
      .eq('tenant_id', tenantContext.tenantId)
      .in('team_id', teamIds);

    if (teamErr) {
      throw mapBookingDbError(teamErr);
    }

    const membershipIds = [...new Set((teamMembers || []).map((r) => r.membership_id))];
    if (membershipIds.length === 0) {
      return [];
    }

    const { data: memberships, error: memErr } = await userClient
      .from('tenant_memberships')
      .select('user_id')
      .eq('tenant_id', tenantContext.tenantId)
      .in('id', membershipIds);

    if (memErr) {
      throw mapBookingDbError(memErr);
    }

    const userIds = [...new Set((memberships || []).map((m) => m.user_id))];
    if (userIds.length === 0) {
      return [];
    }

    query = query.in('booked_by', userIds);
  } else if (tenantContext.role === ROLES.SITE_MANAGER) {
    const officeIds = tenantContext.assignedOfficeIds || [];
    if (officeIds.length === 0) {
      return [];
    }
    query = query.in('office_id', officeIds);
  }

  if (filters.officeId) query = query.eq('office_id', filters.officeId);
  if (filters.status) query = query.eq('status', filters.status);
  if (filters.from) query = query.gte('end_at', filters.from);
  if (filters.to) query = query.lte('start_at', filters.to);

  const { data, error } = await query.order('start_at', { ascending: false }).limit(200);
  if (error) {
    throw mapBookingDbError(error);
  }

  return (data || []).map(mapBookingRow);
}

export async function getBookingById({
  userClient,
  tenantContext,
  userId,
  bookingId,
}) {
  const { data, error } = await userClient
    .from('bookings')
    .select(BOOKING_COLUMNS)
    .eq('tenant_id', tenantContext.tenantId)
    .eq('id', bookingId)
    .maybeSingle();

  if (error) {
    throw mapBookingDbError(error);
  }

  if (!data) {
    throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
  }

  if (!canViewBooking(data, tenantContext, userId)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to view this booking.');
  }

  return mapBookingRow(data);
}

export async function updateBooking({
  userClient,
  tenantContext,
  userId,
  bookingId,
  payload,
}) {
  const { data: existing, error: fetchError } = await userClient
    .from('bookings')
    .select(BOOKING_COLUMNS)
    .eq('tenant_id', tenantContext.tenantId)
    .eq('id', bookingId)
    .maybeSingle();

  if (fetchError) {
    throw mapBookingDbError(fetchError);
  }
  if (!existing) {
    throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
  }

  const isOwner = existing.booked_by === userId;
  const isAssignedMgr =
    tenantContext.role === ROLES.SITE_MANAGER &&
    (tenantContext.assignedOfficeIds || []).includes(existing.office_id);

  if (!isOwner && !isAssignedMgr) {
    throw new AppError(403, 'FORBIDDEN', 'You can only edit your own bookings or bookings in your assigned office.');
  }

  if (!['CONFIRMED', 'PENDING_APPROVAL'].includes(existing.status)) {
    throw new AppError(
      409,
      'INVALID_STATE_TRANSITION',
      `Cannot edit a booking in ${existing.status} status.`
    );
  }

  const updates = {};
  if (payload.title !== undefined) updates.title = payload.title;
  if (payload.notes !== undefined) updates.notes = payload.notes;

  const { data, error } = await userClient
    .from('bookings')
    .update(updates)
    .eq('tenant_id', tenantContext.tenantId)
    .eq('id', bookingId)
    .select(BOOKING_COLUMNS)
    .maybeSingle();

  if (error) {
    throw mapBookingDbError(error);
  }
  if (!data) {
    throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
  }

  return mapBookingRow(data);
}

export async function cancelBooking({
  userClient,
  tenantContext,
  bookingId,
  reason = null,
  requestId = null,
}) {
  const { data, error } = await userClient.rpc('cancel_booking_tx', {
    p_tenant_id: tenantContext.tenantId,
    p_booking_id: bookingId,
    p_reason: reason || null,
    p_request_id: requestId || null,
  });

  if (error) {
    throw mapBookingDbError(error);
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
  }

  return mapBookingRow(row);
}
