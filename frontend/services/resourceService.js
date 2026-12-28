import { apiRequest } from './apiClient.js';

export async function listOffices({ accessToken, tenantId, signal }) {
  const res = await apiRequest('/v1/offices', { accessToken, tenantId, signal });
  return Array.isArray(res?.data) ? res.data : [];
}

export async function listResources({ accessToken, tenantId, filters = {}, signal }) {
  const params = new URLSearchParams();
  if (filters.officeId) params.set('officeId', filters.officeId);
  if (filters.type) params.set('type', filters.type);
  if (filters.category) params.set('category', filters.category);
  if (filters.isRestricted === 'true' || filters.isRestricted === 'false') {
    params.set('isRestricted', filters.isRestricted);
  }
  if (filters.search) params.set('search', filters.search);
  const qs = params.toString();

  const res = await apiRequest(`/v1/resources${qs ? `?${qs}` : ''}`, {
    accessToken,
    tenantId,
    signal,
  });
  return Array.isArray(res?.data) ? res.data : [];
}

/**
 * Fetches server-authoritative occupied (incl. 15-min cleanup & PENDING_APPROVAL)
 * and available intervals from the backend. Frontend NEVER computes authority locally.
 */
export async function getResourceAvailability({
  accessToken,
  tenantId,
  resourceId,
  from,
  to,
  signal,
}) {
  const params = new URLSearchParams({ from, to });
  const res = await apiRequest(
    `/v1/resources/${resourceId}/availability?${params.toString()}`,
    { accessToken, tenantId, signal }
  );
  return res?.data || null;
}

export async function createResource({ accessToken, tenantId, payload }) {
  const res = await apiRequest('/v1/resources', {
    method: 'POST',
    accessToken,
    tenantId,
    body: payload,
  });
  return res?.data || null;
}

export async function setResourceStatus({
  accessToken,
  tenantId,
  resourceId,
  isActive,
}) {
  const res = await apiRequest(`/v1/resources/${resourceId}/status`, {
    method: 'PATCH',
    accessToken,
    tenantId,
    body: { isActive },
  });
  return res?.data || null;
}
