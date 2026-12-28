import { Router } from 'express';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { createResolveTenantContextMiddleware } from '../middleware/resolveTenantContext.js';
import { createAdminRouter } from './adminRoutes.js';
import { createApprovalRouter } from './approvalRoutes.js';
import { createAuditRouter } from './auditRoutes.js';
import { createAuthRouter } from './authRoutes.js';
import { createBookingRouter } from './bookingRoutes.js';
import { createBookingSeriesRouter } from './bookingSeriesRoutes.js';
import healthRoutes from './healthRoutes.js';
import { createMeRouter } from './meRoutes.js';
import { createOfficeRouter } from './officeRoutes.js';
import { createResourceRouter } from './resourceRoutes.js';

export function createApiRouter(deps = {}) {
  const router = Router();

  const authenticate = createAuthenticateMiddleware(deps.authMiddleware);
  const resolveTenantContext = createResolveTenantContextMiddleware(
    deps.tenantMiddleware
  );

  router.use('/health', healthRoutes);
  router.use('/auth', createAuthRouter({ authenticate, authService: deps.authService }));
  router.use('/me', createMeRouter({ authenticate, resolveTenantContext }));
  router.use('/offices', createOfficeRouter({ authenticate, resolveTenantContext }));
  router.use('/resources', createResourceRouter({ authenticate, resolveTenantContext }));
  router.use('/bookings', createBookingRouter({ authenticate, resolveTenantContext }));
  router.use('/booking-series', createBookingSeriesRouter({ authenticate, resolveTenantContext }));
  router.use('/approvals', createApprovalRouter({ authenticate, resolveTenantContext }));
  router.use('/admin', createAdminRouter({ authenticate, resolveTenantContext }));
  router.use('/audit-logs', createAuditRouter({ authenticate, resolveTenantContext }));

  return router;
}

export default createApiRouter();
