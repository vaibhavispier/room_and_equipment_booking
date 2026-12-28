import { apiRequest } from './apiClient.js';

function createIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function createBooking({
  accessToken,
  tenantId,
  payload,
  idempotencyKey = createIdempotencyKey(),
}) {
  const res = await apiRequest('/v1/bookings', {
    method: 'POST',
    accessToken,
    tenantId,
    idempotencyKey,
    body: payload,
  });
  return res?.data || null;
}

export async function createBookingSeries({ accessToken, tenantId, payload }) {
  const res = await apiRequest('/v1/booking-series', {
    method: 'POST',
    accessToken,
    tenantId,
    body: payload,
  });
  return res?.data || null;
}

export async function listMyBookings({ accessToken, tenantId, filters = {}, signal }) {
  const params = new URLSearchParams();
  if (filters.officeId) params.set('officeId', filters.officeId);
  if (filters.status) params.set('status', filters.status);
  const qs = params.toString();

  const res = await apiRequest(`/v1/bookings/me${qs ? `?${qs}` : ''}`, {
    accessToken,
    tenantId,
    signal,
  });
  return Array.isArray(res?.data) ? res.data : [];
}

export async function cancelBooking({ accessToken, tenantId, bookingId, reason }) {
  const res = await apiRequest(`/v1/bookings/${bookingId}/cancel`, {
    method: 'POST',
    accessToken,
    tenantId,
    body: reason ? { reason } : {},
  });
  return res?.data || null;
}
