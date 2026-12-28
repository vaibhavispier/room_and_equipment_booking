import { useAuth } from '../../hooks/useAuth.js';
import { useTenant } from '../../hooks/useTenant.js';

export default function ProfilePage() {
  const { user, logout } = useAuth();
  const {
    profile,
    memberships,
    activeTenant,
    currentRole,
    loading,
    error,
    selectTenant,
    refreshContext,
  } = useTenant();

  return (
    <section className="profile-card" aria-labelledby="profile-heading">
      <div className="profile-card__header">
        <div>
          <h1 id="profile-heading" className="auth-card__title">Account &amp; Organization</h1>
          <p className="auth-card__subtitle">
            Role and organization access are always verified server-side on every API request.
          </p>
        </div>
        <button type="button" className="btn btn--secondary" onClick={logout}>
          Sign out
        </button>
      </div>

      {loading && (
        <div className="status-card" role="status">
          Loading organization context...
        </div>
      )}

      {error && (
        <div className="alert alert--error" role="alert">
          {error}{' '}
          <button type="button" className="btn-link" onClick={refreshContext}>
            Retry
          </button>
        </div>
      )}

      <dl className="profile-details">
        <div>
          <dt>Name</dt>
          <dd>{profile?.fullName || user?.user_metadata?.full_name || 'Not set'}</dd>
        </div>
        <div>
          <dt>Email</dt>
          <dd>{profile?.email || user?.email || '—'}</dd>
        </div>
        <div>
          <dt>Active Organization</dt>
          <dd>{activeTenant?.tenantName || 'None selected'}</dd>
        </div>
        <div>
          <dt>Current Role</dt>
          <dd>
            {currentRole ? (
              <span className="role-badge">{currentRole}</span>
            ) : (
              'No active role'
            )}
          </dd>
        </div>
      </dl>

      {memberships.length > 0 && (
        <div className="form-field">
          <label htmlFor="tenant-switcher">Switch active company</label>
          <select
            id="tenant-switcher"
            value={activeTenant?.tenantId || ''}
            onChange={(e) => selectTenant(e.target.value)}
            disabled={loading}
          >
            {memberships.map((m) => (
              <option key={m.membershipId} value={m.tenantId}>
                {m.tenantName} ({m.role})
              </option>
            ))}
          </select>
        </div>
      )}
    </section>
  );
}
