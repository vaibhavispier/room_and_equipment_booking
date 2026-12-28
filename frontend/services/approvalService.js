import { apiRequest } from './apiClient.js';

export async function listApprovals({ accessToken, tenantId, filters = {}, signal }) {
  const params = new URLSearchParams();
  if (filters.officeId) params.set('officeId', filters.officeId);
  if (filters.status) params.set('status', filters.status);
  const qs = params.toString();

  const res = await apiRequest(`/v1/approvals${qs ? `?${qs}` : ''}`, {
    accessToken,
    tenantId,
    signal,
  });
  return Array.isArray(res?.data) ? res.data : [];
}

export async function approveRequest({ accessToken, tenantId, approvalId, reason = '' }) {
  const res = await apiRequest(`/v1/approvals/${approvalId}/approve`, {
    method: 'POST',
    accessToken,
    tenantId,
    body: reason ? { reason } : {},
  });
  return res?.data || null;
}

export async function rejectRequest({ accessToken, tenantId, approvalId, reason }) {
  const res = await apiRequest(`/v1/approvals/${approvalId}/reject`, {
    method: 'POST',
    accessToken,
    tenantId,
    body: { reason },
  });
  return res?.data || null;
}
