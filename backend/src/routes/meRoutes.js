import { Router } from 'express';
import { getMe } from '../controllers/meController.js';

export function createMeRouter({ authenticate, resolveTenantContext }) {
  const router = Router();

  router.get('/', authenticate, resolveTenantContext, getMe);

  return router;
}
