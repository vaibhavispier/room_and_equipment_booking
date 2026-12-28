import { Router } from 'express';
import { PERMISSIONS, ROLES } from '../config/permissions.js';
import {
  getBooking,
  getMyBookings,
  getTeamBookings,
  patchBooking,
  postBooking,
  postCancelBooking,
} from '../controllers/bookingController.js';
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
  bookingIdParamSchema,
  cancelBookingSchema,
  createBookingSchema,
  listMyBookingsQuerySchema,
  updateBookingSchema,
} from '../validations/bookingValidations.js';

export function createBookingRouter({ authenticate, resolveTenantContext }) {
  const router = Router();

  router.use(authenticate, resolveTenantContext);

  // /me and /team must be declared before /:id
  router.get(
    '/me',
    requirePermission(PERMISSIONS.BOOKINGS_READ),
    validateQuery(listMyBookingsQuerySchema),
    getMyBookings
  );

  router.get(
    '/team',
    requireRoles(ROLES.TEAM_LEAD, ROLES.SITE_MANAGER, ROLES.ADMIN, ROLES.AUDITOR),
    requirePermission(PERMISSIONS.BOOKINGS_READ),
    validateQuery(listMyBookingsQuerySchema),
    getTeamBookings
  );

  router.post(
    '/',
    requireWriteAccess(),
    requirePermission(PERMISSIONS.BOOKINGS_CREATE),
    validateBody(createBookingSchema),
    postBooking
  );

  router.get(
    '/:id',
    requirePermission(PERMISSIONS.BOOKINGS_READ),
    validateParams(bookingIdParamSchema),
    getBooking
  );

  router.patch(
    '/:id',
    requireWriteAccess(),
    requirePermission(PERMISSIONS.BOOKINGS_CANCEL_OWN),
    validateParams(bookingIdParamSchema),
    validateBody(updateBookingSchema),
    patchBooking
  );

  router.post(
    '/:id/cancel',
    requireWriteAccess(),
    requirePermission(PERMISSIONS.BOOKINGS_CANCEL_OWN),
    validateParams(bookingIdParamSchema),
    validateBody(cancelBookingSchema),
    postCancelBooking
  );

  return router;
}
