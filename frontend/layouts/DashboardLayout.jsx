import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import BrandMark from '../components/BrandMark.jsx';
import NavIcon from '../components/NavIcon.jsx';
import { APP_NAME, OFFICES } from '../contants/appConstants.js';
import { getVisibleNavItems } from '../contants/navigation.js';
import { useAuth } from '../hooks/useAuth.js';
import { useTenant } from '../hooks/useTenant.js';

function getInitials(name, email) {
  const source = (name || email || 'U').trim();
  const parts = source.split(/[\s.@]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

export default function DashboardLayout() {
  const { user, logout } = useAuth();
  const { profile, activeTenant, currentRole } = useTenant();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [selectedOfficeId, setSelectedOfficeId] = useState(OFFICES[0].id);

  const navItems = getVisibleNavItems(currentRole);
  const selectedOffice =
    OFFICES.find((office) => office.id === selectedOfficeId) || OFFICES[0];
  const initials = getInitials(
    profile?.fullName || user?.user_metadata?.full_name,
    profile?.email || user?.email
  );

  return (
    <div className="dash-shell">
      <aside
        id="dashboard-sidebar"
        className={`dash-sidebar ${sidebarOpen ? 'dash-sidebar--open' : ''}`}
        aria-label="Sidebar navigation"
      >
        <div className="dash-sidebar__brand">
          <Link
            to="/dashboard"
            className="app-brand"
            onClick={() => setSidebarOpen(false)}
          >
            <BrandMark size={30} />
            <span>{APP_NAME}</span>
          </Link>
        </div>

        <nav className="dash-nav" aria-label="Workspace sections">
          {navItems.map((item) => (
            <NavLink
              key={item.key}
              to={item.to}
              className={({ isActive }) =>
                `dash-nav__link ${isActive ? 'dash-nav__link--active' : ''}`
              }
              onClick={() => setSidebarOpen(false)}
            >
              <NavIcon name={item.key} size={18} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="dash-sidebar__footer">
          <Link
            to="/profile"
            className="dash-nav__link"
            onClick={() => setSidebarOpen(false)}
          >
            <NavIcon name="profile" size={18} />
            <span>Account &amp; Org</span>
          </Link>
        </div>
      </aside>

      {sidebarOpen && (
        <button
          type="button"
          className="dash-backdrop"
          aria-label="Close navigation menu"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <div className="dash-content">
        <header className="dash-header">
          <div className="dash-header__left">
            <button
              type="button"
              className="btn btn--secondary btn--sm dash-menu-toggle"
              aria-controls="dashboard-sidebar"
              aria-expanded={sidebarOpen}
              onClick={() => setSidebarOpen((open) => !open)}
            >
              <NavIcon name="menu" size={16} />
              Menu
            </button>

            <div className="office-selector">
              <NavIcon name="globe" size={16} />
              <label htmlFor="office-selector" className="sr-only">
                Active office
              </label>
              <select
                id="office-selector"
                value={selectedOfficeId}
                onChange={(e) => setSelectedOfficeId(e.target.value)}
              >
                {OFFICES.map((office) => (
                  <option key={office.id} value={office.id}>
                    {office.city} ({office.timezone})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="dash-header__right">
            {activeTenant?.tenantName && (
              <span className="app-header__tag">
                {activeTenant.tenantName}
                {currentRole ? ` · ${currentRole}` : ''}
              </span>
            )}
            <Link to="/profile" className="app-nav__link" title="Account & Organization">
              <span className="user-avatar" aria-hidden="true">
                {initials}
              </span>
            </Link>
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={logout}
            >
              <NavIcon name="logout" size={15} />
              Sign out
            </button>
          </div>
        </header>

        <main className="dash-main">
          <Outlet context={{ selectedOffice }} />
        </main>
      </div>
    </div>
  );
}
