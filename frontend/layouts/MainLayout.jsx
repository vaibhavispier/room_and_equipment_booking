import { Link, Outlet } from 'react-router-dom';
import BrandMark from '../components/BrandMark.jsx';
import { APP_NAME } from '../contants/appConstants.js';
import { useAuth } from '../hooks/useAuth.js';
import { useTenant } from '../hooks/useTenant.js';

export default function MainLayout() {
  const { isAuthenticated, logout } = useAuth();
  const { activeTenant, currentRole } = useTenant();

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header__inner">
          <Link to="/" className="app-brand">
            <BrandMark size={32} />
            <span>{APP_NAME}</span>
          </Link>

          <nav className="app-nav" aria-label="Primary navigation">
            {isAuthenticated ? (
              <>
                {activeTenant?.tenantName && (
                  <span className="app-header__tag">
                    {activeTenant.tenantName}
                    {currentRole ? ` · ${currentRole}` : ''}
                  </span>
                )}
                <Link to="/dashboard" className="app-nav__link">
                  Dashboard
                </Link>
                <Link to="/profile" className="app-nav__link">
                  Account
                </Link>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={logout}
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="app-nav__link">
                  Sign in
                </Link>
                <Link to="/admin" className="app-nav__link">
                  Admin
                </Link>
                <Link to="/signup" className="btn btn--primary btn--sm">
                  Sign up
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="app-main">
        <Outlet />
      </main>

      <footer className="app-footer">
        <div className="app-footer__inner">
          <span>{APP_NAME}</span>
          <span>Bengaluru &middot; London &middot; New York</span>
        </div>
      </footer>
    </div>
  );
}
