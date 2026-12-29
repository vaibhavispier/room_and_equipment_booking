import { useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import EmptyState from '../../components/EmptyState.jsx';
import NavIcon from '../../components/NavIcon.jsx';
import SectionCard from '../../components/SectionCard.jsx';
import StatCard from '../../components/StatCard.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useDocumentMeta } from '../../hooks/useDocumentMeta.js';
import { useTenant } from '../../hooks/useTenant.js';
import { apiRequest } from '../../services/apiClient.js';

const WEEKLY_LIMIT_HOURS = 10;

export default function DashboardPage() {
  const { selectedOffice } = useOutletContext() || {};
  const { accessToken, user } = useAuth();
  const { profile, activeTenant, currentRole } = useTenant();

  useDocumentMeta({
    title: 'Dashboard — Room & Equipment Booking System',
    description: 'Manage room and equipment reservations, weekly quotas, and approvals.',
    robots: 'noindex, nofollow',
  });

  const [bookings, setBookings] = useState([]);
  const [resources, setResources] = useState([]);
  const [approvals, setApprovals] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const canSeeApprovals = ['SITE_MANAGER', 'ADMIN', 'AUDITOR'].includes(currentRole);
  const displayName =
    profile?.fullName || user?.user_metadata?.full_name || 'there';

  useEffect(() => {
    if (!accessToken || !activeTenant?.tenantId) {
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError('');

    const tenantId = activeTenant.tenantId;
    const reqOpts = { accessToken, tenantId, signal: controller.signal };

    const requests = [
      apiRequest('/v1/bookings/me', reqOpts).catch(() => ({ data: [] })),
      apiRequest('/v1/resources', reqOpts).catch(() => ({ data: [] })),
      canSeeApprovals
        ? apiRequest('/v1/approvals?status=PENDING', reqOpts).catch(() => ({ data: [] }))
        : Promise.resolve({ data: [] }),
    ];

    Promise.all(requests)
      .then(([bkRes, resRes, appRes]) => {
        if (controller.signal.aborted) return;
        setBookings(Array.isArray(bkRes?.data) ? bkRes.data : []);
        setResources(Array.isArray(resRes?.data) ? resRes.data : []);
        setApprovals(Array.isArray(appRes?.data) ? appRes.data : []);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(err?.message || 'Unable to load dashboard summary.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [accessToken, activeTenant?.tenantId, canSeeApprovals]);

  const upcomingBookings = bookings
    .filter((b) => ['CONFIRMED', 'PENDING_APPROVAL'].includes(b.status))
    .slice(0, 5);

  const activeResourceCount = resources.filter((r) => r.isActive).length;
  const restrictedResourceCount = resources.filter(
    (r) => r.isActive && r.isRestricted
  ).length;
  const usedHours = bookings
    .filter((b) => ['CONFIRMED', 'PENDING_APPROVAL'].includes(b.status))
    .reduce((sum, b) => {
      const ms = Date.parse(b.endAt) - Date.parse(b.startAt);
      return sum + (Number.isFinite(ms) && ms > 0 ? ms / 3600000 : 0);
    }, 0);
  const clampedHours = Math.min(WEEKLY_LIMIT_HOURS, Math.round(usedHours * 10) / 10);
  const usagePct = Math.min(100, Math.round((clampedHours / WEEKLY_LIMIT_HOURS) * 100));

  return (
    <div className="dash-page">
      <div className="dash-hero anim-in">
        <div>
          <h1 className="dash-hero__title">Welcome back, {displayName}</h1>
          <p className="dash-hero__subtitle">
            {selectedOffice
              ? `${selectedOffice.city} · ${selectedOffice.timezone}`
              : 'Global office overview'}
            {activeTenant?.tenantName ? ` · ${activeTenant.tenantName}` : ''}
          </p>
        </div>
        {['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER'].includes(currentRole) && (
          <Link to="/book" className="btn btn--primary">
            <NavIcon name="book" size={17} />
            Book a Resource
          </Link>
        )}
        {currentRole === 'ADMIN' && (
          <Link to="/resources" className="btn btn--primary">
            <NavIcon name="resources" size={17} />
            Add Resource
          </Link>
        )}
      </div>

      {error && (
        <div className="alert alert--error" role="alert">
          {error}
        </div>
      )}

      {loading && (
        <div className="status-card" role="status">
          Loading dashboard data...
        </div>
      )}

      <div className="stat-grid" aria-label="Key metrics">
        <div className="stagger-1">
          <StatCard
            label="Upcoming Bookings"
            value={upcomingBookings.length}
            hint="Confirmed & pending approval"
            icon="my-bookings"
          />
        </div>
        <div className="stagger-2">
          <StatCard
            label="Available Resources"
            value={activeResourceCount}
            hint={`${restrictedResourceCount} require Site Manager approval`}
            icon="resources"
          />
        </div>
        <div className="stagger-3">
          <StatCard
            label="Weekly Usage"
            value={`${clampedHours}h / ${WEEKLY_LIMIT_HOURS}h`}
            hint="Excludes 15-min cleanup interval"
            tone={usagePct >= 90 ? 'warning' : 'default'}
            icon="clock"
          />
        </div>
        <div className="stagger-4">
          <StatCard
            label="Pending Approvals"
            value={approvals.length}
            hint="Expire after 24 hours"
            tone={approvals.length > 0 ? 'warning' : 'default'}
            icon="approvals"
          />
        </div>
      </div>

      <div className="dash-grid">
        <SectionCard
          title="Weekly Usage"
          subtitle="Local calendar week quota (Monday 00:00 start)"
        >
          <div
            className="usage-bar"
            role="progressbar"
            aria-valuenow={usagePct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Weekly booking quota used"
          >
            <div className="usage-bar__fill" style={{ width: `${usagePct}%` }} />
          </div>
          <p className="usage-meta">
            <strong>{clampedHours} hours</strong> used of {WEEKLY_LIMIT_HOURS} hours (
            {Math.max(0, Math.round((WEEKLY_LIMIT_HOURS - clampedHours) * 10) / 10)} hours
            remaining). Pending and confirmed reservations count; cancelled, rejected,
            and expired reservations are excluded.
          </p>
        </SectionCard>

        <SectionCard
          title="Resource Availability Summary"
          subtitle="Rooms & shared equipment status"
          action={
            <Link to="/resources" className="section-link">
              View all
            </Link>
          }
        >
          {resources.length === 0 ? (
            <EmptyState
              title="No resources loaded"
              description="Connect your Supabase backend or add rooms and equipment to see live availability."
            />
          ) : (
            <ul className="compact-list">
              {resources.slice(0, 5).map((item) => (
                <li key={item.id} className="compact-list__item">
                  <div>
                    <p className="compact-list__title">{item.name}</p>
                    <p className="compact-list__meta">
                      {item.type} {item.category ? `· ${item.category}` : ''}{' '}
                      {item.isRestricted ? '· Approval Required' : ''}
                    </p>
                  </div>
                  <StatusBadge status={item.isActive ? 'CONFIRMED' : 'CANCELLED'} />
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title="Upcoming Bookings"
          subtitle="Your confirmed and pending reservations"
          action={
            <Link to="/bookings/me" className="section-link">
              My bookings
            </Link>
          }
        >
          {upcomingBookings.length === 0 ? (
            <EmptyState
              title="No upcoming bookings"
              description="Reserve a meeting room or piece of equipment to get started."
            />
          ) : (
            <ul className="compact-list">
              {upcomingBookings.map((booking) => (
                <li key={booking.id} className="compact-list__item">
                  <div>
                    <p className="compact-list__title">{booking.title}</p>
                    <p className="compact-list__meta">
                      {new Date(booking.startAt).toLocaleString()}
                    </p>
                  </div>
                  <StatusBadge status={booking.status} />
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        {canSeeApprovals && (
          <SectionCard
            title="Pending Approvals"
            subtitle="Restricted equipment awaiting Site Manager review"
            action={
              <Link to="/approvals" className="section-link">
                Review queue
              </Link>
            }
          >
            {approvals.length === 0 ? (
              <EmptyState
                title="Queue is clear"
                description="No restricted equipment requests are awaiting approval."
              />
            ) : (
              <ul className="compact-list">
                {approvals.slice(0, 5).map((approval) => (
                  <li key={approval.id} className="compact-list__item">
                    <div>
                      <p className="compact-list__title">
                        Request {approval.id.slice(0, 8)}
                      </p>
                      <p className="compact-list__meta">
                        Expires {new Date(approval.expiresAt).toLocaleString()}
                      </p>
                    </div>
                    <StatusBadge
                      status={approval.isExpired ? 'EXPIRED' : approval.status}
                    />
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        )}

        <SectionCard
          title="Recent Activity"
          subtitle="Latest reservation and approval updates"
        >
          {bookings.length === 0 ? (
            <EmptyState
              title="No recent activity"
              description="Booking confirmations, cancellations, and approval decisions will appear here."
            />
          ) : (
            <ul className="compact-list">
              {bookings.slice(0, 5).map((item) => (
                <li key={`act-${item.id}`} className="compact-list__item">
                  <div>
                    <p className="compact-list__title">{item.title}</p>
                    <p className="compact-list__meta">
                      Updated {new Date(item.updatedAt || item.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <StatusBadge status={item.status} />
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
