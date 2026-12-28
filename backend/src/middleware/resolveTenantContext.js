import { resolveUserContext } from '../services/tenantContextService.js';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createResolveTenantContextMiddleware({
  resolveContext = resolveUserContext,
} = {}) {
  return async function resolveTenantContext(req, _res, next) {
    try {
      const headerTenantId = req.get('X-Tenant-Id') || req.get('X-Company-Id') || null;
      const requestedTenantId =
        headerTenantId && UUID_REGEX.test(headerTenantId.trim())
          ? headerTenantId.trim()
          : headerTenantId
            ? headerTenantId.trim()
            : null;

      // Selection hint only — always verified against live tenant_memberships in DB
      const context = await resolveContext({
        userClient: req.supabaseUserClient,
        userId: req.auth.userId,
        email: req.auth.email,
        requestedTenantId,
      });

      req.me = context;
      req.tenantContext = context.activeTenant;
      next();
    } catch (err) {
      next(err);
    }
  };
}
