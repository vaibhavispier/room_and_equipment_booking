import { Router } from 'express';
import { PERMISSIONS, ROLES } from '../config/permissions.js';
import {
  getApproval,
  getApprovals,
  postApproveRequest,
  postRejectRequest,
} from '../controllers/approvalController.js';
import {
  requirePermission,
  requireRoles,
  requireWriteAccess,
} from '../middleware/authorize.js';
import {
  validateBody,
  validateParams,
  validateQuery,
} from '../middleware/validate.js';
import {
  approvalIdParamSchema,
  approveRequestSchema,
  listApprovalsQuerySchema,
  rejectRequestSchema,
} from '../validations/approvalValidations.js';

export function createApprovalRouter({ authenticate, resolveTenantContext }) {
  const router = Router();

  router.use(authenticate, resolveTenantContext);

  router.get('/', validateQuery(listApprovalsQuerySchema), getApprovals);

  router.get('/:id', validateParams(approvalIdParamSchema), getApproval);

  // Strictly SITE_MANAGER only — ADMIN does NOT automatically become SITE_MANAGER
  router.post(
    '/:id/approve',
    requireWriteAccess(),
    requireRoles(ROLES.SITE_MANAGER),
    requirePermission(PERMISSIONS.APPROVALS_DECIDE_ASSIGNED),
    validateParams(approvalIdParamSchema),
    validateBody(approveRequestSchema),
    postApproveRequest
  );

  router.post(
    '/:id/reject',
    requireWriteAccess(),
    requireRoles(ROLES.SITE_MANAGER),
    requirePermission(PERMISSIONS.APPROVALS_DECIDE_ASSIGNED),
    validateParams(approvalIdParamSchema),
    validateBody(rejectRequestSchema),
    postRejectRequest
  );

  return router;
}
