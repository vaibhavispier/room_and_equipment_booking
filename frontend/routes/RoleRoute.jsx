import { Link } from 'react-router-dom';
import EmptyState from '../components/EmptyState.jsx';
import SectionCard from '../components/SectionCard.jsx';
import { useTenant } from '../hooks/useTenant.js';

/**
 * UX-level role guard for frontend routes.
 * Security authority remains strictly enforced by Express middleware and PostgreSQL RLS.
 */
export default function RoleRoute({ allowedRoles, children }) {
  const { currentRole, loading } = useTenant();

  if (loading) {
    return (
      <div className="status-card" role="status">
        Verifying organization access...
      </div>
    );
  }

  if (!currentRole || !allowedRoles.includes(currentRole)) {
    return (
      <div className="dash-page">
        <SectionCard title="Access restricted">
          <EmptyState
            title="You do not have permission to view this section"
            description={`Required role: ${allowedRoles.join(', ')}. Your current role is ${currentRole || 'none'}.`}
            action={
              <Link to="/dashboard" className="btn btn--secondary btn--sm">
                Return to Dashboard
              </Link>
            }
          />
        </SectionCard>
      </div>
    );
  }

  return children;
}
