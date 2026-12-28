import EmptyState from './EmptyState.jsx';
import StatusBadge from './StatusBadge.jsx';

function formatLocalRange(localStart, localEnd) {
  const s = localStart ? localStart.replace('T', ' ').slice(0, 16) : '';
  const e = localEnd ? localEnd.replace('T', ' ').slice(0, 16) : '';
  return `${s} → ${e}`;
}

/**
 * Displays server-authoritative occupied (including 15-min cleanup buffer & pending approval)
 * and available intervals in the office's local time zone.
 * Does NOT calculate availability locally.
 */
export default function AvailabilityCalendar({
  availability,
  loading,
  error,
  onRefresh,
}) {
  if (loading) {
    return (
      <div className="status-card" role="status">
        Loading server availability...
      </div>
    );
  }

  if (error) {
    return (
      <div className="alert alert--error" role="alert">
        {error}{' '}
        {onRefresh && (
          <button type="button" className="btn-link" onClick={onRefresh}>
            Retry
          </button>
        )}
      </div>
    );
  }

  if (!availability) {
    return (
      <EmptyState
        title="Select a resource"
        description="Choose a room or equipment item to view its server-verified availability."
      />
    );
  }

  const occupied = availability.occupied || [];
  const available = availability.available || [];

  return (
    <div className="availability-cal">
      <div className="availability-cal__meta">
        <span>
          Time zone: <strong>{availability.officeTimezone}</strong>
        </span>
        <span>
          Cleanup buffer: <strong>{availability.cleanupMinutes} min</strong>
        </span>
        {onRefresh && (
          <button type="button" className="btn btn--secondary btn--sm" onClick={onRefresh}>
            Refresh
          </button>
        )}
      </div>

      <h3 className="availability-cal__heading">Occupied Intervals (incl. cleanup)</h3>
      {occupied.length === 0 ? (
        <p className="availability-cal__empty">No active or pending reservations in this window.</p>
      ) : (
        <ul className="compact-list">
          {occupied.map((slot, idx) => (
            <li key={`${slot.startAt}-${idx}`} className="compact-list__item">
              <div>
                <p className="compact-list__title">
                  {formatLocalRange(slot.localStart, slot.localCleanupEnd)}
                </p>
                <p className="compact-list__meta">
                  Booked end: {slot.localEnd?.replace('T', ' ').slice(0, 16)} ·{' '}
                  {slot.isOwnBooking ? 'Your booking' : 'Reserved (details hidden)'}
                </p>
              </div>
              <StatusBadge status={slot.status} />
            </li>
          ))}
        </ul>
      )}

      <h3 className="availability-cal__heading">Available Windows</h3>
      {available.length === 0 ? (
        <p className="availability-cal__empty">No open slots in the selected range.</p>
      ) : (
        <ul className="compact-list">
          {available.map((gap, idx) => (
            <li key={`${gap.startAt}-${idx}`} className="compact-list__item">
              <p className="compact-list__title">
                {formatLocalRange(gap.localStart, gap.localEnd)}
              </p>
              <span className="status-badge status-badge--success">Available</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
