import { getSupabaseAdminClient } from '../config/supabase.js';
import { ROLES } from '../config/permissions.js';
import { AppError } from '../utils/AppError.js';
import { mapBookingDbError } from '../utils/pgErrorMapper.js';

const APPROVAL_COLUMNS =
  'id, tenant_id, office_id, booking_id, series_id, requested_by, status, decided_by, decision_reason, decided_at, expires_at, created_at, updated_at';

function mapApprovalRow(row, nowMs = Date.now()) {
  const expiresAtMs = Date.parse(row.expires_at);
  return {
    id: row.id,
    tenantId: row.tenant_id,
    officeId: row.office_id,
    bookingId: row.booking_id || null,
    seriesId: row.series_id || null,
    requestedBy: row.requested_by,
    status: row.status,
    isExpired: row.status === 'EXPIRED' || (row.status === 'PENDING' && expiresAtMs <= nowMs),
    decidedBy: row.decided_by || null,
    decisionReason: row.decision_reason || null,
    decidedAt: row.decided_at || null,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function canViewApproval(row, tenantContext, userId) {
  if (row.requested_by === userId) return true;
  if (tenantContext.role === ROLES.ADMIN || tenantContext.role === ROLES.AUDITOR) {
    return true;
  }
  if (
    tenantContext.role === ROLES.SITE_MANAGER &&
    (tenantContext.assignedOfficeIds || []).includes(row.office_id)
  ) {
    return true;
  }
  return false;
}

export async function listApprovals({
  userClient,
  tenantContext,
  userId,
  filters = {},
}) {
  let query = userClient
    .from('booking_approvals')
    .select(APPROVAL_COLUMNS)
    .eq('tenant_id', tenantContext.tenantId);

  if (filters.officeId) query = query.eq('office_id', filters.officeId);
  if (filters.status) query = query.eq('status', filters.status);

  const { data, error } = await query.order('created_at', { ascending: false }).limit(200);
  if (error) {
    throw mapBookingDbError(error);
  }

  const nowMs = Date.now();
  return (data || [])
    .filter((row) => canViewApproval(row, tenantContext, userId))
    .map((row) => mapApprovalRow(row, nowMs));
}

export async function getApprovalById({
  userClient,
  tenantContext,
  userId,
  approvalId,
}) {
  const { data, error } = await userClient
    .from('booking_approvals')
    .select(APPROVAL_COLUMNS)
    .eq('tenant_id', tenantContext.tenantId)
    .eq('id', approvalId)
    .maybeSingle();

  if (error) {
    throw mapBookingDbError(error);
  }
  if (!data) {
    throw new AppError(404, 'APPROVAL_NOT_FOUND', 'Approval request not found.');
  }
  if (!canViewApproval(data, tenantContext, userId)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to view this approval.');
  }

  return mapApprovalRow(data);
}

/**
 * Decides an approval atomically via decide_approval_tx().
 * If the approval expired before decision, the RPC commits EXPIRED (releasing
 * the blocked resource immediately) and this service returns 409 APPROVAL_EXPIRED.
 */
export async function decideApproval({
  userClient,
  tenantContext,
  approvalId,
  decision,
  reason = null,
  requestId = null,
}) {
  const { data, error } = await userClient.rpc('decide_approval_tx', {
    p_tenant_id: tenantContext.tenantId,
    p_approval_id: approvalId,
    p_decision: decision,
    p_reason: reason || null,
    p_request_id: requestId || null,
  });

  if (error) {
    throw mapBookingDbError(error);
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) {
    throw new AppError(404, 'APPROVAL_NOT_FOUND', 'Approval request not found.');
  }

  if (row.status === 'EXPIRED') {
    throw new AppError(
      409,
      'APPROVAL_EXPIRED',
      'Approval request expired after 24 hours; the resource has been released.'
    );
  }

  return mapApprovalRow(row);
}

/**
 * Background expiry sweep using the isolated service_role client.
 */
export async function runApprovalExpirySweep({ adminClient = getSupabaseAdminClient() } = {}) {
  if (!adminClient) {
    return { skipped: true, expiredCount: 0 };
  }

  const { data, error } = await adminClient.rpc('expire_pending_approvals', {
    p_tenant_id: null,
  });

  if (error) {
    throw mapBookingDbError(error);
  }

  return { skipped: false, expiredCount: Number(data || 0) };
}
