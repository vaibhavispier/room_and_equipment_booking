import { Router } from 'express';
import { PERMISSIONS, ROLES } from '../config/permissions.js';
import {
  getInvitations,
  getMemberships,
  patchMembership,
  putMembershipOffices,
} from '../controllers/adminController.js';
import {
  requirePermission,
  requireRoles,
  requireWriteAccess,
} from '../middleware/authorize.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import {
  membershipIdParamSchema,
  updateMembershipOfficesSchema,
  updateMembershipSchema,
} from '../validations/adminValidations.js';

export function createAdminRouter({ authenticate, resolveTenantContext }) {
  const router = Router();

  router.use(authenticate, resolveTenantContext);

  router.get(
    '/memberships',
    requirePermission(PERMISSIONS.USERS_READ),
    getMemberships
  );

  router.patch(
    '/memberships/:id',
    requireWriteAccess(),
    requireRoles(ROLES.ADMIN),
    requirePermission(PERMISSIONS.USERS_MANAGE),
    validateParams(membershipIdParamSchema),
    validateBody(updateMembershipSchema),
    patchMembership
  );

  router.put(
    '/memberships/:id/offices',
    requireWriteAccess(),
    requireRoles(ROLES.ADMIN),
    requirePermission(PERMISSIONS.USERS_MANAGE),
    validateParams(membershipIdParamSchema),
    validateBody(updateMembershipOfficesSchema),
    putMembershipOffices
  );

  router.get(
    '/invitations',
    requirePermission(PERMISSIONS.USERS_READ),
    getInvitations
  );

  return router;
}
