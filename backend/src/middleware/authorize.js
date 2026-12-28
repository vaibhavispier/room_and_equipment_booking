import { hasPermission, ROLES } from '../config/permissions.js';
import { AppError } from '../utils/AppError.js';

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function requireContext(req) {
  const ctx = req.tenantContext;
  if (!ctx || !ctx.tenantId || !ctx.role || ctx.status !== 'ACTIVE') {
    throw new AppError(
      403,
      'TENANT_CONTEXT_REQUIRED',
      'Active tenant membership context is required.'
    );
  }
  return ctx;
}

/**
 * Strictly requires the caller's live role to be in allowedRoles.
 * ADMIN does NOT automatically pass requireRoles('SITE_MANAGER').
 */
export function requireRoles(...allowedRoles) {
  const allowedSet = new Set(allowedRoles);
  return function roleGuard(req, _res, next) {
    try {
      const ctx = requireContext(req);
      if (!allowedSet.has(ctx.role)) {
        throw new AppError(
          403,
          'ROLE_FORBIDDEN',
          `Role ${ctx.role} is not permitted to perform this action.`
        );
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Checks a named permission from the centralized ROLE_PERMISSIONS matrix.
 */
export function requirePermission(permission) {
  return function permissionGuard(req, _res, next) {
    try {
      const ctx = requireContext(req);
      if (!hasPermission(ctx.role, permission)) {
        throw new AppError(
          403,
          'PERMISSION_DENIED',
          `Missing required permission: ${permission}.`
        );
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Blocks AUDITOR (and any non-active role) on mutating HTTP methods.
 */
export function requireWriteAccess() {
  return function writeGuard(req, _res, next) {
    try {
      const ctx = requireContext(req);
      if (WRITE_METHODS.has(req.method) && ctx.role === ROLES.AUDITOR) {
        throw new AppError(
          403,
          'AUDITOR_READ_ONLY',
          'Auditor role has read-only access and cannot modify records.'
        );
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Ensures the target resource belongs to the caller's active tenant.
 * No role may access another tenant.
 */
export function requireTenantScope(getTargetTenantId) {
  return function tenantScopeGuard(req, _res, next) {
    try {
      const ctx = requireContext(req);
      const targetTenantId = getTargetTenantId(req);

      if (!targetTenantId || targetTenantId !== ctx.tenantId) {
        throw new AppError(
          403,
          'TENANT_SCOPE_DENIED',
          'Access to resources outside your active organization is forbidden.'
        );
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Enforces office-scoped access for SITE_MANAGER (no implicit bypass for ADMIN).
 */
export function requireOfficeScope(getTargetOfficeId, { allowRoles = [] } = {}) {
  const bypassSet = new Set(allowRoles);
  return function officeScopeGuard(req, _res, next) {
    try {
      const ctx = requireContext(req);
      const targetOfficeId = getTargetOfficeId(req);

      if (bypassSet.has(ctx.role)) {
        next();
        return;
      }

      if (!targetOfficeId) {
        throw new AppError(
          400,
          'OFFICE_ID_REQUIRED',
          'Target office identifier is required.'
        );
      }

      const assigned = Array.isArray(ctx.assignedOfficeIds)
        ? ctx.assignedOfficeIds
        : [];

      if (!assigned.includes(targetOfficeId)) {
        throw new AppError(
          403,
          'OFFICE_SCOPE_DENIED',
          'You are not assigned to the requested office.'
        );
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Enforces team-scoped access for TEAM_LEAD (assigned or lead teams).
 */
export function requireTeamScope(
  getTargetTeamId,
  { requireLead = false, allowRoles = [] } = {}
) {
  const bypassSet = new Set(allowRoles);
  return function teamScopeGuard(req, _res, next) {
    try {
      const ctx = requireContext(req);
      const targetTeamId = getTargetTeamId(req);

      if (bypassSet.has(ctx.role)) {
        next();
        return;
      }

      if (!targetTeamId) {
        throw new AppError(
          400,
          'TEAM_ID_REQUIRED',
          'Target team identifier is required.'
        );
      }

      const allowedTeams = requireLead
        ? ctx.leadTeamIds || []
        : ctx.assignedTeamIds || [];

      if (!allowedTeams.includes(targetTeamId)) {
        throw new AppError(
          403,
          'TEAM_SCOPE_DENIED',
          'You do not have access to the requested team.'
        );
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}
