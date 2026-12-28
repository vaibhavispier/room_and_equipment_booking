import { AppError } from '../utils/AppError.js';

export async function listAuditLogs({ userClient, tenantContext, filters = {} }) {
  let query = userClient
    .from('audit_logs')
    .select(
      'id, tenant_id, actor_user_id, actor_role, action, entity_type, entity_id, before_data, after_data, request_id, created_at'
    )
    .eq('tenant_id', tenantContext.tenantId);

  if (filters.action) query = query.eq('action', filters.action);
  if (filters.entityType) query = query.eq('entity_type', filters.entityType);

  const { data, error } = await query
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) {
    console.error('[auditService] listAuditLogs failed:', {
      code: error.code,
      message: error.message,
    });
    throw new AppError(500, 'AUDIT_LOGS_LIST_FAILED', 'Unable to load audit logs.');
  }

  return (data || []).map((row) => ({
    id: row.id,
    tenantId: row.tenant_id,
    actorUserId: row.actor_user_id || null,
    actorRole: row.actor_role || null,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id || null,
    beforeData: row.before_data || null,
    afterData: row.after_data || null,
    requestId: row.request_id || null,
    createdAt: row.created_at,
  }));
}
