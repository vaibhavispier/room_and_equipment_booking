export const NAV_ITEMS = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    to: '/dashboard',
    roles: ['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER', 'ADMIN', 'AUDITOR'],
  },
  {
    key: 'offices',
    label: 'Offices',
    to: '/offices',
    roles: ['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER', 'ADMIN', 'AUDITOR'],
  },
  {
    key: 'resources',
    label: 'Rooms & Equipment',
    to: '/resources',
    roles: ['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER', 'ADMIN', 'AUDITOR'],
  },
  {
    key: 'book',
    label: 'Book a Resource',
    to: '/book',
    roles: ['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER'],
  },
  {
    key: 'my-bookings',
    label: 'My Bookings',
    to: '/bookings/me',
    roles: ['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER'],
  },
  {
    key: 'team-bookings',
    label: 'Team Bookings',
    to: '/bookings/team',
    roles: ['TEAM_LEAD', 'SITE_MANAGER', 'ADMIN', 'AUDITOR'],
  },
  {
    key: 'approvals',
    label: 'Approvals',
    to: '/approvals',
    roles: ['SITE_MANAGER', 'ADMIN', 'AUDITOR'],
  },
  {
    key: 'users',
    label: 'User Management',
    to: '/users',
    roles: ['ADMIN', 'AUDITOR'],
  },
  {
    key: 'audit-logs',
    label: 'Audit Logs',
    to: '/audit-logs',
    roles: ['ADMIN', 'AUDITOR'],
  },
];

/**
 * UX visibility filter only. Real authorization is enforced by Express & PostgreSQL RLS.
 */
export function getVisibleNavItems(role) {
  if (!role) {
    return NAV_ITEMS.filter((item) =>
      ['dashboard', 'offices', 'resources'].includes(item.key)
    );
  }
  return NAV_ITEMS.filter((item) => item.roles.includes(role));
}
