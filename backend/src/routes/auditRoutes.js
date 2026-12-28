import { Router } from 'express';
import { PERMISSIONS } from '../config/permissions.js';
import { getAuditLogs } from '../controllers/auditController.js';
import { requirePermission } from '../middleware/authorize.js';

export function createAuditRouter({ authenticate, resolveTenantContext }) {
  const router = Router();

  router.use(authenticate, resolveTenantContext);

  // Strictly read-only: only ADMIN and AUDITOR hold AUDIT_READ
  router.get('/', requirePermission(PERMISSIONS.AUDIT_READ), getAuditLogs);

  return router;
}
