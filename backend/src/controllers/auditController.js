import { listAuditLogs } from '../services/auditService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getAuditLogs = asyncHandler(async (req, res) => {
  const logs = await listAuditLogs({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    filters: {
      action: req.query.action || undefined,
      entityType: req.query.entityType || undefined,
    },
  });

  res.status(200).json({ data: logs, requestId: req.requestId });
});
