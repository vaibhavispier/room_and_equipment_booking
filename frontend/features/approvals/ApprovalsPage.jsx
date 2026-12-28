import { useEffect, useState } from 'react';
import EmptyState from '../../components/EmptyState.jsx';
import SectionCard from '../../components/SectionCard.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useTenant } from '../../hooks/useTenant.js';
import {
  approveRequest,
  listApprovals,
  rejectRequest,
} from '../../services/approvalService.js';
import { formatExpiryCountdown } from '../../utils/roleUtils.js';
import { formatBookingApiError } from '../../validations/bookingValidation.js';

export default function ApprovalsPage() {
  const { accessToken } = useAuth();
  const { activeTenant, currentRole } = useTenant();

  const [approvals, setApprovals] = useState([]);
  const [statusFilter, setStatusFilter] = useState('PENDING');
  const [selectedId, setSelectedId] = useState(null);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Only SITE_MANAGER may decide approvals (ADMIN & AUDITOR are read-only)
  const canDecide = currentRole === 'SITE_MANAGER';

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  async function load(signal, { preserveError = false } = {}) {
    if (!accessToken || !activeTenant?.tenantId) return;
    setLoading(true);
    if (!preserveError) setError('');
    try {
      const rows = await listApprovals({
        accessToken,
        tenantId: activeTenant.tenantId,
        filters: statusFilter ? { status: statusFilter } : {},
        signal,
      });
      if (!signal?.aborted) {
        setApprovals(rows);
        if (rows.length > 0 && !rows.some((r) => r.id === selectedId)) {
          setSelectedId(rows[0].id);
        } else if (rows.length === 0) {
          setSelectedId(null);
        }
      }
    } catch (err) {
      if (!signal?.aborted && !preserveError) {
        setError(err?.message || 'Unable to load approvals.');
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [accessToken, activeTenant?.tenantId, statusFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  const selected = approvals.find((a) => a.id === selectedId) || null;

  async function handleDecision(decision) {
    if (!selected || !canDecide) return;
    setError('');
    setMessage('');

    if (decision === 'REJECT' && reason.trim().length < 2) {
      setError('A rejection reason (at least 2 characters) is required.');
      return;
    }

    setBusy(true);
    try {
      if (decision === 'APPROVE') {
        await approveRequest({
          accessToken,
          tenantId: activeTenant.tenantId,
          approvalId: selected.id,
          reason: reason.trim(),
        });
        setMessage('Request approved. The booking is now confirmed.');
      } else {
        await rejectRequest({
          accessToken,
          tenantId: activeTenant.tenantId,
          approvalId: selected.id,
          reason: reason.trim(),
        });
        setMessage('Request rejected. The resource slot has been released.');
      }
      setReason('');
      await load();
    } catch (err) {
      setError(formatBookingApiError(err));
      await load(undefined, { preserveError: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dash-page">
      <div className="dash-page__header">
        <div>
          <h1 className="dash-page__title">Restricted Equipment Approvals</h1>
          <p className="dash-page__subtitle">
            {canDecide
              ? 'Review pending requests for your assigned offices before the 24-hour expiry.'
              : 'Read-only approval oversight. Only assigned Site Managers may approve or reject.'}
          </p>
        </div>

        <select
          aria-label="Filter approvals by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
          <option value="EXPIRED">Expired</option>
          <option value="">All</option>
        </select>
      </div>

      {error && <div className="alert alert--error" role="alert">{error}</div>}
      {message && <div className="alert alert--success" role="status">{message}</div>}
      {loading && <div className="status-card" role="status">Loading approvals...</div>}

      <div className="dash-grid">
        <SectionCard title="Approval Queue" subtitle="Select a request to view details">
          {!loading && approvals.length === 0 ? (
            <EmptyState
              title="No approval requests"
              description="Restricted equipment bookings awaiting review will appear here."
            />
          ) : (
            <ul className="compact-list">
              {approvals.map((item) => (
                <li key={item.id} className="compact-list__item">
                  <button
                    type="button"
                    className={`queue-item ${item.id === selectedId ? 'queue-item--active' : ''}`}
                    onClick={() => setSelectedId(item.id)}
                  >
                    <div>
                      <p className="compact-list__title">Request {item.id.slice(0, 8)}</p>
                      <p className="compact-list__meta">
                        {item.status === 'PENDING'
                          ? formatExpiryCountdown(item.expiresAt, nowMs)
                          : `Decided ${item.decidedAt ? new Date(item.decidedAt).toLocaleString() : ''}`}
                      </p>
                    </div>
                    <StatusBadge status={item.isExpired ? 'EXPIRED' : item.status} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard title="Approval Details" subtitle="Live 24-hour expiry tracking">
          {!selected ? (
            <EmptyState
              title="Select an approval"
              description="Choose a request from the queue to inspect expiry countdown and details."
            />
          ) : (
            <div className="approval-detail">
              <dl className="profile-details">
                <div>
                  <dt>Status</dt>
                  <dd><StatusBadge status={selected.isExpired ? 'EXPIRED' : selected.status} /></dd>
                </div>
                <div>
                  <dt>Expiry Countdown</dt>
                  <dd>
                    {selected.status === 'PENDING'
                      ? formatExpiryCountdown(selected.expiresAt, nowMs)
                      : 'Finalized'}
                  </dd>
                </div>
                <div>
                  <dt>Target</dt>
                  <dd>{selected.seriesId ? `Series ${selected.seriesId.slice(0, 8)}` : `Booking ${selected.bookingId?.slice(0, 8) || '—'}`}</dd>
                </div>
                <div>
                  <dt>Expires At</dt>
                  <dd>{new Date(selected.expiresAt).toLocaleString()}</dd>
                </div>
              </dl>

              {selected.decisionReason && (
                <p className="compact-list__meta">
                  <strong>Reason:</strong> {selected.decisionReason}
                </p>
              )}

              {canDecide && selected.status === 'PENDING' && !selected.isExpired && (
                <div className="auth-form">
                  <div className="form-field">
                    <label htmlFor="approval-reason">Notes / Rejection Reason</label>
                    <input
                      id="approval-reason"
                      type="text"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="Required when rejecting"
                    />
                  </div>
                  <div className="compact-list__actions">
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={busy}
                      onClick={() => handleDecision('APPROVE')}
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      className="btn btn--secondary"
                      disabled={busy}
                      onClick={() => handleDecision('REJECT')}
                    >
                      Reject
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
