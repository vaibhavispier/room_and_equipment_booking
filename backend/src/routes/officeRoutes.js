import { Router } from 'express';
import { PERMISSIONS, ROLES } from '../config/permissions.js';
import {
  getOffice,
  getOffices,
  patchOffice,
  postOffice,
} from '../controllers/officeController.js';
import {
  requirePermission,
  requireRoles,
  requireWriteAccess,
} from '../middleware/authorize.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import {
  createOfficeSchema,
  updateOfficeSchema,
  uuidParamSchema,
} from '../validations/officeValidations.js';

export function createOfficeRouter({ authenticate, resolveTenantContext }) {
  const router = Router();

  router.use(authenticate, resolveTenantContext);

  router.get('/', requirePermission(PERMISSIONS.OFFICES_READ), getOffices);

  router.get(
    '/:id',
    requirePermission(PERMISSIONS.OFFICES_READ),
    validateParams(uuidParamSchema),
    getOffice
  );

  router.post(
    '/',
    requireWriteAccess(),
    requireRoles(ROLES.ADMIN),
    requirePermission(PERMISSIONS.OFFICES_MANAGE_ALL),
    validateBody(createOfficeSchema),
    postOffice
  );

  router.patch(
    '/:id',
    requireWriteAccess(),
    requireRoles(ROLES.ADMIN, ROLES.SITE_MANAGER),
    validateParams(uuidParamSchema),
    validateBody(updateOfficeSchema),
    patchOffice
  );

  return router;
}
