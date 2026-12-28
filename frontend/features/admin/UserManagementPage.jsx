import { useEffect, useState } from 'react';
import EmptyState from '../../components/EmptyState.jsx';
import SectionCard from '../../components/SectionCard.jsx';
import StatCard from '../../components/StatCard.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useTenant } from '../../hooks/useTenant.js';
import {
  fetchReadOnlyCollection,
  listOffices,
  updateMembership,
  updateMembershipOffices,
} from '../../services/adminService.js';

const ROLE_OPTIONS = ['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER', 'ADMIN', 'AUDITOR'];

function mapStatusForBadge(status) {
  if (status === 'ACTIVE') return 'CONFIRMED';
  if (status === 'INVITED') return 'PENDING_APPROVAL';
  if (status === 'SUSPENDED') return 'REJECTED';
  return status;
}

export default function UserManagementPage() {
  const { accessToken, user } = useAuth();
  const { activeTenant, currentRole } = useTenant();
  const [tab, setTab] = useState('users');
  const [memberships, setMemberships] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [offices, setOffices] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const isReadOnly = currentRole !== 'ADMIN';

  async function load(signal) {
    if (!accessToken || !activeTenant?.tenantId) return;
    setLoading(true);
    setError('');
    try {
      const [memRes, invRes, officeRows] = await Promise.all([
        fetchReadOnlyCollection('/v1/admin/memberships', {
          accessToken,
          tenantId: activeTenant.tenantId,
          signal,
        }),
        fetchReadOnlyCollection('/v1/admin/invitations', {
          accessToken,
          tenantId: activeTenant.tenantId,
          signal,
        }),
        listOffices({
          accessToken,
          tenantId: activeTenant.tenantId,
          signal,
        }).catch(() => []),
      ]);
      if (signal?.aborted) return;
      setMemberships(memRes.items);
      setInvitations(invRes.items);
      setOffices(officeRows);
      if (memRes.error) setError(memRes.error);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [accessToken, activeTenant?.tenantId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleUpdate(membershipId, payload, successText) {
    setBusyId(membershipId);
    setError('');
    setMessage('');
    try {
      await updateMembership({
        accessToken,
        tenantId: activeTenant.tenantId,
        membershipId,
        payload,
      });
      setMessage(successText);
      await load();
    } catch (err) {
      setError(err?.message || 'Unable to update user membership.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleOffice(membership, officeId) {
    const current = Array.isArray(membership.officeIds) ? membership.officeIds : [];
    const next = current.includes(officeId)
      ? current.filter((id) => id !== officeId)
      : [...current, officeId];

    setBusyId(membership.id);
    setError('');
    setMessage('');
    try {
      await updateMembershipOffices({
        accessToken,
        tenantId: activeTenant.tenantId,
        membershipId: membership.id,
        officeIds: next,
      });
      setMessage(`Updated office access for ${membership.email || 'user'}.`);
      await load();
    } catch (err) {
      setError(err?.message || 'Unable to update office access.');
    } finally {
      setBusyId(null);
    }
  }

  const pendingCount = memberships.filter((m) => m.status === 'INVITED').length;

  return (
    <div className="dash-page">
      <div className="dash-page__header">
        <div>
          <h1 className="dash-page__title">User Management</h1>
          <p className="dash-page__subtitle">
            {isReadOnly
              ? 'Read-only directory view (Auditor).'
              : 'Approve newly registered users, assign roles, and manage company access.'}
          </p>
        </div>
      </div>

      {error && <div className="alert alert--error" role="alert">{error}</div>}
      {message && <div className="alert alert--success" role="status">{message}</div>}

      <div className="tab-bar" role="tablist" aria-label="User management sections">
        {[
          {
            id: 'users',
            label: `Company Users & Roles${pendingCount > 0 ? ` (${pendingCount} pending)` : ''}`,
          },
          { id: 'invitations', label: 'Invitations' },
          { id: 'reports', label: 'Reports' },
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

      {loading && <div className="status-card" role="status">Loading organization data...</div>}

      {tab === 'users' && (
        <SectionCard
          title="Company Users & Role Management"
          subtitle="New signups appear as Pending Approval (INVITED) until approved by an Admin. Changes apply on the user's next protected API request."
        >
          {memberships.length === 0 ? (
            <EmptyState
              title="No memberships loaded"
              description="Run migration 0011 in Supabase SQL Editor to auto-create user profiles and backfill existing users."
            />
          ) : (
            <ul className="compact-list">
              {memberships.map((m) => {
                const isSelf = m.userId === user?.id;
                const isBusy = busyId === m.id;

                return (
                  <li key={m.id} className="compact-list__item" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                      <div>
                        <p className="compact-list__title">
                          {m.fullName || m.email || m.userId}
                          {isSelf ? ' (You)' : ''}
                        </p>
                        <p className="compact-list__meta">
                          {m.email || 'No email'} · {m.status === 'INVITED' ? 'Pending Admin Approval' : m.status}
                        </p>
                      </div>

                      <div className="compact-list__actions">
                        <StatusBadge status={mapStatusForBadge(m.status)} />

                        {isReadOnly || isSelf ? (
                          <span className="role-badge">{m.role}</span>
                        ) : (
                          <>
                            <select
                              aria-label={`Role for ${m.email || m.userId}`}
                              value={m.role}
                              disabled={isBusy}
                              onChange={(e) =>
                                handleUpdate(
                                  m.id,
                                  { role: e.target.value },
                                  `Updated role for ${m.email || 'user'} to ${e.target.value}.`
                                )
                              }
                            >
                              {ROLE_OPTIONS.map((roleOpt) => (
                                <option key={roleOpt} value={roleOpt}>
                                  {roleOpt}
                                </option>
                              ))}
                            </select>

                            {m.status === 'INVITED' && (
                              <button
                                type="button"
                                className="btn btn--primary btn--sm"
                                disabled={isBusy}
                                onClick={() =>
                                  handleUpdate(
                                    m.id,
                                    { status: 'ACTIVE', role: m.role },
                                    `Approved and activated ${m.email || 'user'}.`
                                  )
                                }
                              >
                                Approve
                              </button>
                            )}

                            {m.status === 'ACTIVE' && (
                              <button
                                type="button"
                                className="btn btn--secondary btn--sm"
                                disabled={isBusy}
                                onClick={() =>
                                  handleUpdate(
                                    m.id,
                                    { status: 'SUSPENDED' },
                                    `Suspended ${m.email || 'user'}.`
                                  )
                                }
                              >
                                Suspend
                              </button>
                            )}

                            {m.status === 'SUSPENDED' && (
                              <button
                                type="button"
                                className="btn btn--secondary btn--sm"
                                disabled={isBusy}
                                onClick={() =>
                                  handleUpdate(
                                    m.id,
                                    { status: 'ACTIVE' },
                                    `Reactivated ${m.email || 'user'}.`
                                  )
                                }
                              >
                                Reactivate
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {offices.length > 0 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.6rem' }}>
                        <span className="compact-list__meta" style={{ fontWeight: 600 }}>Offices:</span>
                        {offices.map((office) => {
                          const assigned = (m.officeIds || []).includes(office.id);
                          if (isReadOnly) {
                            return assigned ? (
                              <span key={office.id} className="role-badge">
                                {office.code}
                              </span>
                            ) : null;
                          }
                          return (
                            <label key={office.id} className="mode-chip">
                              <input
                                type="checkbox"
                                checked={assigned}
                                disabled={isBusy}
                                onChange={() => handleToggleOffice(m, office.id)}
                              />
                              <span>{office.city} ({office.code})</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      )}

      {tab === 'invitations' && (
        <SectionCard title="Invitations" subtitle="Token-hashed tenant invitations">
          {invitations.length === 0 ? (
            <EmptyState
              title="No pending invitations"
              description="Sent invitations and their expiry status will appear here."
            />
          ) : (
            <ul className="compact-list">
              {invitations.map((inv) => (
                <li key={inv.id} className="compact-list__item">
                  <div>
                    <p className="compact-list__title">{inv.email}</p>
                    <p className="compact-list__meta">Role: {inv.role} · Status: {inv.status}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      )}

      {tab === 'reports' && (
        <div className="stat-grid">
          <StatCard label="Pending Approval" value={pendingCount} tone={pendingCount > 0 ? 'warning' : 'default'} />
          <StatCard label="Active Members" value={memberships.filter((m) => m.status === 'ACTIVE').length} />
          <StatCard label="Site Managers" value={memberships.filter((m) => m.role === 'SITE_MANAGER').length} />
          <StatCard label="Admins" value={memberships.filter((m) => m.role === 'ADMIN').length} />
        </div>
      )}
    </div>
  );
}
