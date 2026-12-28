import { useEffect, useState } from 'react';
import EmptyState from '../../components/EmptyState.jsx';
import SectionCard from '../../components/SectionCard.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useTenant } from '../../hooks/useTenant.js';
import { fetchReadOnlyCollection } from '../../services/adminService.js';

export default function TeamBookingsPage() {
  const { accessToken } = useAuth();
  const { activeTenant } = useTenant();
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [available, setAvailable] = useState(true);

  useEffect(() => {
    if (!accessToken || !activeTenant?.tenantId) return;
    const controller = new AbortController();
    setLoading(true);
    fetchReadOnlyCollection('/v1/bookings/team', {
      accessToken,
      tenantId: activeTenant.tenantId,
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        setBookings(result.items);
        setAvailable(result.available);
        setError(result.error || '');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [accessToken, activeTenant?.tenantId]);

  const teamCount = activeTenant?.assignedTeamIds?.length || 0;

  return (
    <div className="dash-page">
      <div className="dash-page__header">
        <div>
          <h1 className="dash-page__title">Team Bookings</h1>
          <p className="dash-page__subtitle">
            Assigned team calendar &amp; booking visibility ({teamCount} assigned team{teamCount === 1 ? '' : 's'}).
          </p>
        </div>
      </div>

      {error && <div className="alert alert--error" role="alert">{error}</div>}
      {loading && <div className="status-card" role="status">Loading team calendar...</div>}

      <SectionCard title="Assigned Team Schedule" subtitle="Grouped chronologically">
        {!loading && bookings.length === 0 ? (
          <EmptyState
            title={available ? 'No team bookings yet' : 'Team bookings feed not yet connected'}
            description="Reservations made by members of your assigned team will appear here."
          />
        ) : (
          <ul className="compact-list">
            {bookings.map((bk) => (
              <li key={bk.id} className="compact-list__item">
                <div>
                  <p className="compact-list__title">{bk.title}</p>
                  <p className="compact-list__meta">
                    {new Date(bk.startAt).toLocaleString()} → {new Date(bk.endAt).toLocaleString()}
                  </p>
                </div>
                <StatusBadge status={bk.status} />
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
