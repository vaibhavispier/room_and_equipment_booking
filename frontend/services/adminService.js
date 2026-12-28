import { apiRequest } from './apiClient.js';

export async function listOffices({ accessToken, tenantId, signal }) {
  const res = await apiRequest('/v1/offices', { accessToken, tenantId, signal });
  return Array.isArray(res?.data) ? res.data : [];
}

export async function createOffice({ accessToken, tenantId, payload }) {
  const res = await apiRequest('/v1/offices', {
    method: 'POST',
    accessToken,
    tenantId,
    body: payload,
  });
  return res?.data || null;
}

export async function updateMembership({
  accessToken,
  tenantId,
  membershipId,
  payload,
}) {
  const res = await apiRequest(`/v1/admin/memberships/${membershipId}`, {
    method: 'PATCH',
    accessToken,
    tenantId,
    body: payload,
  });
  return res?.data || null;
}

export async function updateMembershipOffices({
  accessToken,
  tenantId,
  membershipId,
  officeIds,
}) {
  const res = await apiRequest(`/v1/admin/memberships/${membershipId}/offices`, {
    method: 'PUT',
    accessToken,
    tenantId,
    body: { officeIds },
  });
  return res?.data || null;
}

export async function fetchReadOnlyCollection(path, { accessToken, tenantId, signal }) {
  try {
    const res = await apiRequest(path, { accessToken, tenantId, signal });
    return { items: Array.isArray(res?.data) ? res.data : [], available: true, error: null };
  } catch (err) {
    if (err?.status === 404) {
      return { items: [], available: false, error: null };
    }
    return { items: [], available: true, error: err?.message || 'Unable to load records.' };
  }
}
