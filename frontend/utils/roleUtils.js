/**
 * Formats remaining time until an approval's 24-hour expiration.
 */
export function formatExpiryCountdown(expiresAt, nowMs = Date.now()) {
  const targetMs = Date.parse(expiresAt);
  if (!Number.isFinite(targetMs)) return 'Unknown';
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) return 'Expired';

  const totalMinutes = Math.floor(diffMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}h ${minutes}m remaining`;
}

export const ROUTE_ROLE_ACCESS = Object.freeze({
  '/dashboard': ['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER', 'ADMIN', 'AUDITOR'],
  '/offices': ['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER', 'ADMIN', 'AUDITOR'],
  '/resources': ['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER', 'ADMIN', 'AUDITOR'],
  '/book': ['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER'],
  '/bookings/me': ['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER'],
  '/bookings/team': ['TEAM_LEAD', 'SITE_MANAGER', 'ADMIN', 'AUDITOR'],
  '/approvals': ['SITE_MANAGER', 'ADMIN', 'AUDITOR'],
  '/users': ['ADMIN', 'AUDITOR'],
  '/audit-logs': ['ADMIN', 'AUDITOR'],
});

export function canRoleAccessRoute(role, path) {
  const allowed = ROUTE_ROLE_ACCESS[path];
  if (!allowed) return false;
  return allowed.includes(role);
}
