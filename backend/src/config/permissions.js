export const ROLES = Object.freeze({
  MEMBER: 'MEMBER',
  TEAM_LEAD: 'TEAM_LEAD',
  SITE_MANAGER: 'SITE_MANAGER',
  ADMIN: 'ADMIN',
  AUDITOR: 'AUDITOR',
});

export const PERMISSIONS = Object.freeze({
  // Read capabilities
  OFFICES_READ: 'offices:read',
  RESOURCES_READ: 'resources:read',
  BOOKINGS_READ: 'bookings:read',
  TEAMS_READ_ASSIGNED: 'teams:read:assigned',
  TEAMS_READ_ALL: 'teams:read:all',
  APPROVALS_READ_ASSIGNED: 'approvals:read:assigned',
  APPROVALS_READ_ALL: 'approvals:read:all',
  USERS_READ: 'users:read',
  AUDIT_READ: 'audit:read',

  // Write capabilities (never granted to AUDITOR)
  BOOKINGS_CREATE: 'bookings:create',
  BOOKINGS_CANCEL_OWN: 'bookings:cancel:own',
  BOOKINGS_CANCEL_ASSIGNED_OFFICE: 'bookings:cancel:assigned_office',
  OFFICES_MANAGE_ASSIGNED: 'offices:manage:assigned',
  RESOURCES_MANAGE_ASSIGNED: 'resources:manage:assigned',
  APPROVALS_DECIDE_ASSIGNED: 'approvals:decide:assigned',
  TENANT_MANAGE: 'tenant:manage',
  USERS_MANAGE: 'users:manage',
  OFFICES_MANAGE_ALL: 'offices:manage:all',
  RESOURCES_MANAGE_ALL: 'resources:manage:all',
  TEAMS_MANAGE_ALL: 'teams:manage:all',
});

const MEMBER_PERMISSIONS = [
  PERMISSIONS.OFFICES_READ,
  PERMISSIONS.RESOURCES_READ,
  PERMISSIONS.BOOKINGS_READ,
  PERMISSIONS.BOOKINGS_CREATE,
  PERMISSIONS.BOOKINGS_CANCEL_OWN,
];

/**
 * Centralized RBAC permission matrix.
 * Key invariants:
 * - ADMIN does NOT automatically inherit SITE_MANAGER permissions (no APPROVALS_DECIDE_ASSIGNED).
 * - AUDITOR is strictly read-only (zero write permissions).
 * - SITE_MANAGER is scoped strictly to assigned offices.
 */
export const ROLE_PERMISSIONS = Object.freeze({
  [ROLES.MEMBER]: Object.freeze([...MEMBER_PERMISSIONS]),
  [ROLES.TEAM_LEAD]: Object.freeze([
    ...MEMBER_PERMISSIONS,
    PERMISSIONS.TEAMS_READ_ASSIGNED,
  ]),
  [ROLES.SITE_MANAGER]: Object.freeze([
    ...MEMBER_PERMISSIONS,
    PERMISSIONS.OFFICES_MANAGE_ASSIGNED,
    PERMISSIONS.RESOURCES_MANAGE_ASSIGNED,
    PERMISSIONS.APPROVALS_READ_ASSIGNED,
    PERMISSIONS.APPROVALS_DECIDE_ASSIGNED,
    PERMISSIONS.BOOKINGS_CANCEL_ASSIGNED_OFFICE,
  ]),
  [ROLES.ADMIN]: Object.freeze([
    PERMISSIONS.OFFICES_READ,
    PERMISSIONS.RESOURCES_READ,
    PERMISSIONS.BOOKINGS_READ,
    PERMISSIONS.TEAMS_READ_ALL,
    PERMISSIONS.USERS_READ,
    PERMISSIONS.AUDIT_READ,
    PERMISSIONS.APPROVALS_READ_ALL,
    PERMISSIONS.TENANT_MANAGE,
    PERMISSIONS.USERS_MANAGE,
    PERMISSIONS.OFFICES_MANAGE_ALL,
    PERMISSIONS.RESOURCES_MANAGE_ALL,
    PERMISSIONS.TEAMS_MANAGE_ALL,
  ]),
  [ROLES.AUDITOR]: Object.freeze([
    PERMISSIONS.OFFICES_READ,
    PERMISSIONS.RESOURCES_READ,
    PERMISSIONS.BOOKINGS_READ,
    PERMISSIONS.TEAMS_READ_ALL,
    PERMISSIONS.APPROVALS_READ_ALL,
    PERMISSIONS.USERS_READ,
    PERMISSIONS.AUDIT_READ,
  ]),
});

export function hasPermission(role, permission) {
  const perms = ROLE_PERMISSIONS[role];
  if (!perms) {
    return false;
  }
  return perms.includes(permission);
}
