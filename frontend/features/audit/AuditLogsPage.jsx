import { useEffect, useState } from 'react';
import EmptyState from '../../components/EmptyState.jsx';
import SectionCard from '../../components/SectionCard.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useTenant } from '../../hooks/useTenant.js';
import { fetchReadOnlyCollection } from '../../services/adminService.js';

/**
 * Strictly read-only interface for AUDITOR and ADMIN oversight.
 * Contains ZERO write, edit, approve, reject, or delete controls.
 */
export default function AuditLogsPage() {
  const { accessToken } = useAuth();
  const { activeTenant } = useTenant();
  const [tab, setTab] = useState('audit');
  const [auditLogs, setAuditLogs] = useState([]);
  const [bookingHistory, setBookingHistory] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!accessToken || !activeTenant?.tenantId) return;
    const controller = new AbortController();
    setLoading(true);
    Promise.all([
      fetchReadOnlyCollection('/v1/audit-logs', {
        accessToken,
        tenantId: activeTenant.tenantId,
        signal: controller.signal,
      }),
      fetchReadOnlyCollection('/v1/bookings/team', {
        accessToken,
        tenantId: activeTenant.tenantId,
        signal: controller.signal,
      }),
    ])
      .then(([auditRes, bkRes]) => {
        if (controller.signal.aborted) return;
        setAuditLogs(auditRes.items);
        setBookingHistory(bkRes.items);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [accessToken, activeTenant?.tenantId]);

  return (
    <div className="dash-page">
      <div className="dash-page__header">
        <div>
          <h1 className="dash-page__title">Audit Logs &amp; Oversight</h1>
          <p className="dash-page__subtitle">
            Read-only, append-only history. No records can be modified or deleted.
          </p>
        </div>
      </div>

      <div className="tab-bar" role="tablist" aria-label="Audit views">
        {[
          { id: 'audit', label: 'Audit Log Viewer' },
          { id: 'history', label: 'Booking History' },
          { id: 'activity', label: 'User Activity' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`tab-btn ${tab === item.id ? 'tab-btn--active' : ''}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading && <div className="status-card" role="status">Loading read-only audit records...</div>}

      {tab === 'audit' && (
        <SectionCard title="Audit Log Viewer" subtitle="Immutable append-only events">
          {auditLogs.length === 0 ? (
            <EmptyState
              title="No audit events loaded"
              description="Connect the audit log API to inspect immutable security, approval, and booking events."
            />
          ) : (
            <ul className="compact-list">
              {auditLogs.map((log) => (
                <li key={log.id} className="compact-list__item">
                  <div>
                    <p className="compact-list__title">{log.action}</p>
                    <p className="compact-list__meta">
                      {log.entityType} · Role: {log.actorRole || 'SYSTEM'} ·{' '}
                      {new Date(log.createdAt).toLocaleString()}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      )}

      {tab === 'history' && (
        <SectionCard title="Read-Only Booking History">
          {bookingHistory.length === 0 ? (
            <EmptyState
              title="No booking history loaded"
              description="Confirmed, cancelled, rejected, and expired reservations appear here read-only."
            />
          ) : (
            <ul className="compact-list">
              {bookingHistory.map((bk) => (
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
      )}

      {tab === 'activity' && (
        <SectionCard title="User Activity">
          {auditLogs.length === 0 ? (
            <EmptyState
              title="No user activity loaded"
              description="Actor activity summaries will display here once audit events are recorded."
            />
          ) : (
            <ul className="compact-list">
              {auditLogs.slice(0, 20).map((log) => (
                <li key={`ua-${log.id}`} className="compact-list__item">
                  <div>
                    <p className="compact-list__title">{log.actorRole || 'SYSTEM'} — {log.action}</p>
                    <p className="compact-list__meta">{new Date(log.createdAt).toLocaleString()}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      )}
    </div>
  );
}
