import { useEffect, useState } from 'react';
import EmptyState from '../../components/EmptyState.jsx';
import SectionCard from '../../components/SectionCard.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useTenant } from '../../hooks/useTenant.js';
import { cancelBooking, listMyBookings } from '../../services/bookingService.js';
import { formatBookingApiError } from '../../validations/bookingValidation.js';

export default function MyBookingsPage() {
  const { accessToken } = useAuth();
  const { activeTenant } = useTenant();

  const [bookings, setBookings] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  async function load(signal) {
    if (!accessToken || !activeTenant?.tenantId) return;
    setLoading(true);
    setError('');
    try {
      const rows = await listMyBookings({
        accessToken,
        tenantId: activeTenant.tenantId,
        filters: statusFilter ? { status: statusFilter } : {},
        signal,
      });
      if (!signal?.aborted) setBookings(rows);
    } catch (err) {
      if (!signal?.aborted) setError(err?.message || 'Unable to load your bookings.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [accessToken, activeTenant?.tenantId, statusFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleCancel(bookingId) {
    setBusyId(bookingId);
    setError('');
    try {
      await cancelBooking({
        accessToken,
        tenantId: activeTenant?.tenantId,
        bookingId,
        reason: 'Cancelled by requester',
      });
      await load();
    } catch (err) {
      setError(formatBookingApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="dash-page">
      <div className="dash-page__header">
        <div>
          <h1 className="dash-page__title">My Bookings</h1>
          <p className="dash-page__subtitle">View approval status or cancel active reservations.</p>
        </div>

        <div className="form-field">
          <label htmlFor="my-bk-status" className="sr-only">Filter by status</label>
          <select
            id="my-bk-status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="CONFIRMED">Confirmed</option>
            <option value="PENDING_APPROVAL">Pending Approval</option>
            <option value="CANCELLED">Cancelled</option>
            <option value="REJECTED">Rejected</option>
            <option value="EXPIRED">Expired</option>
          </select>
        </div>
      </div>

      {error && <div className="alert alert--error" role="alert">{error}</div>}
      {loading && <div className="status-card" role="status">Loading bookings...</div>}

      <SectionCard title="Reservations">
        {!loading && bookings.length === 0 ? (
          <EmptyState
            title="No bookings found"
            description="Your confirmed, pending, and past reservations will appear here."
          />
        ) : (
          <ul className="compact-list">
            {bookings.map((bk) => {
              const canCancel = ['CONFIRMED', 'PENDING_APPROVAL'].includes(bk.status);
              return (
                <li key={bk.id} className="compact-list__item">
                  <div>
                    <p className="compact-list__title">{bk.title}</p>
                    <p className="compact-list__meta">
                      {new Date(bk.startAt).toLocaleString()} →{' '}
                      {new Date(bk.endAt).toLocaleString()}
                      {bk.seriesId ? ' · Recurring series' : ''}
                    </p>
                  </div>
                  <div className="compact-list__actions">
                    <StatusBadge status={bk.status} />
                    {canCancel && (
                      <button
                        type="button"
                        className="btn btn--secondary btn--sm"
                        disabled={busyId === bk.id}
                        onClick={() => handleCancel(bk.id)}
                      >
                        {busyId === bk.id ? 'Cancelling...' : 'Cancel'}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
