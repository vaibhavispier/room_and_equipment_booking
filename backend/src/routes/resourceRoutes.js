import { Router } from 'express';
import { PERMISSIONS, ROLES } from '../config/permissions.js';
import {
  getAvailability,
  getResource,
  getResources,
  patchResource,
  patchResourceStatus,
  postResource,
} from '../controllers/resourceController.js';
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
import { availabilityQuerySchema } from '../validations/availabilityValidations.js';
import {
  createResourceSchema,
  listResourcesQuerySchema,
  resourceIdParamSchema,
  updateResourceSchema,
  updateResourceStatusSchema,
} from '../validations/resourceValidations.js';

export function createResourceRouter({ authenticate, resolveTenantContext }) {
  const router = Router();

  router.use(authenticate, resolveTenantContext);

  router.get(
    '/',
    requirePermission(PERMISSIONS.RESOURCES_READ),
    validateQuery(listResourcesQuerySchema),
    getResources
  );

  router.get(
    '/:id/availability',
    requirePermission(PERMISSIONS.RESOURCES_READ),
    validateParams(resourceIdParamSchema),
    validateQuery(availabilityQuerySchema),
    getAvailability
  );

  router.get(
    '/:id',
    requirePermission(PERMISSIONS.RESOURCES_READ),
    validateParams(resourceIdParamSchema),
    getResource
  );

  router.post(
    '/',
    requireWriteAccess(),
    requireRoles(ROLES.ADMIN, ROLES.SITE_MANAGER),
    validateBody(createResourceSchema),
    postResource
  );

  router.patch(
    '/:id',
    requireWriteAccess(),
    requireRoles(ROLES.ADMIN, ROLES.SITE_MANAGER),
    validateParams(resourceIdParamSchema),
    validateBody(updateResourceSchema),
    patchResource
  );

  router.patch(
    '/:id/status',
    requireWriteAccess(),
    requireRoles(ROLES.ADMIN, ROLES.SITE_MANAGER),
    validateParams(resourceIdParamSchema),
    validateBody(updateResourceStatusSchema),
    patchResourceStatus
  );

  return router;
}
