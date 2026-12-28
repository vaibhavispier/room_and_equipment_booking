import { Router } from 'express';
import { PERMISSIONS } from '../config/permissions.js';
import {
  getBookingSeries,
  postBookingSeries,
} from '../controllers/bookingSeriesController.js';
import {
  requirePermission,
  requireWriteAccess,
} from '../middleware/authorize.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import {
  createBookingSeriesSchema,
  seriesIdParamSchema,
} from '../validations/bookingSeriesValidations.js';

export function createBookingSeriesRouter({ authenticate, resolveTenantContext }) {
  const router = Router();

  router.use(authenticate, resolveTenantContext);

  router.post(
    '/',
    requireWriteAccess(),
    requirePermission(PERMISSIONS.BOOKINGS_CREATE),
    validateBody(createBookingSeriesSchema),
    postBookingSeries
  );

  router.get(
    '/:id',
    requirePermission(PERMISSIONS.BOOKINGS_READ),
    validateParams(seriesIdParamSchema),
    getBookingSeries
  );

  return router;
}
