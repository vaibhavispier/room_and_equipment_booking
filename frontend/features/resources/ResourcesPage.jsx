import { useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import EmptyState from '../../components/EmptyState.jsx';
import SectionCard from '../../components/SectionCard.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useTenant } from '../../hooks/useTenant.js';
import {
  createResource,
  listOffices,
  listResources,
  setResourceStatus,
} from '../../services/resourceService.js';

const EMPTY_FORM = {
  officeId: '',
  type: 'ROOM',
  code: '',
  name: '',
  capacity: '',
  location: '',
  category: '',
  cleanupMinutes: '15',
  isRestricted: false,
  description: '',
};

export default function ResourcesPage() {
  const { selectedOffice } = useOutletContext() || {};
  const { accessToken } = useAuth();
  const { activeTenant, currentRole } = useTenant();

  const canManage = currentRole === 'ADMIN' || currentRole === 'SITE_MANAGER';
  const canBook = ['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER'].includes(currentRole);

  const [offices, setOffices] = useState([]);
  const [officeId, setOfficeId] = useState('');
  const [type, setType] = useState('');
  const [isRestricted, setIsRestricted] = useState('');
  const [search, setSearch] = useState('');
  const [resources, setResources] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const manageableOffices =
    currentRole === 'ADMIN'
      ? offices
      : offices.filter((o) =>
          (activeTenant?.assignedOfficeIds || []).includes(o.id)
        );

  useEffect(() => {
    if (!accessToken || !activeTenant?.tenantId) return;
    const controller = new AbortController();
    listOffices({ accessToken, tenantId: activeTenant.tenantId, signal: controller.signal })
      .then((rows) => {
        if (controller.signal.aborted) return;
        setOffices(rows);
        if (rows.length > 0 && !form.officeId) {
          const defaultOffice =
            currentRole === 'ADMIN'
              ? rows[0]
              : rows.find((o) =>
                  (activeTenant?.assignedOfficeIds || []).includes(o.id)
                ) || rows[0];
          setForm((prev) => ({ ...prev, officeId: defaultOffice?.id || '' }));
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [accessToken, activeTenant?.tenantId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadResources(signal) {
    if (!accessToken || !activeTenant?.tenantId) return;
    setLoading(true);
    setError('');
    try {
      const rows = await listResources({
        accessToken,
        tenantId: activeTenant.tenantId,
        filters: { officeId, type, isRestricted, search: search.trim() },
        signal,
      });
      if (!signal?.aborted) setResources(rows);
    } catch (err) {
      if (!signal?.aborted) setError(err?.message || 'Unable to load resources.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    loadResources(controller.signal);
    return () => controller.abort();
  }, [accessToken, activeTenant?.tenantId, officeId, type, isRestricted, search]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleCreate(event) {
    event.preventDefault();
    setError('');
    setMessage('');

    const targetOfficeId = form.officeId || manageableOffices[0]?.id || '';
    if (!targetOfficeId) {
      setError('Please select an office for this resource.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        officeId: targetOfficeId,
        type: form.type,
        code: form.code.trim().toUpperCase(),
        name: form.name.trim(),
        description: form.description.trim() || null,
        capacity: form.capacity ? Number(form.capacity) : null,
        location: form.location.trim() || null,
        category: form.category.trim() || null,
        cleanupMinutes: Math.max(15, Number(form.cleanupMinutes) || 15),
        isRestricted: Boolean(form.isRestricted),
        isActive: true,
      };
      const created = await createResource({
        accessToken,
        tenantId: activeTenant.tenantId,
        payload,
      });
      setMessage(`Created resource "${created?.name || payload.name}".`);
      setForm({
        ...EMPTY_FORM,
        officeId: targetOfficeId,
      });
      setShowCreate(false);
      await loadResources();
    } catch (err) {
      setError(err?.message || 'Unable to create resource.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleStatus(resource) {
    setBusyId(resource.id);
    setError('');
    setMessage('');
    try {
      await setResourceStatus({
        accessToken,
        tenantId: activeTenant.tenantId,
        resourceId: resource.id,
        isActive: !resource.isActive,
      });
      setMessage(
        `${resource.name} is now ${!resource.isActive ? 'active' : 'inactive'}.`
      );
      await loadResources();
    } catch (err) {
      setError(err?.message || 'Unable to update resource status.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="dash-page">
      <div className="dash-page__header">
        <div>
          <h1 className="dash-page__title">Rooms &amp; Equipment</h1>
          <p className="dash-page__subtitle">
            {selectedOffice
              ? `${selectedOffice.city} · ${selectedOffice.timezone}`
              : 'Browse bookable resources'}
          </p>
        </div>

        <div className="compact-list__actions">
          {canManage && (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => setShowCreate((prev) => !prev)}
            >
              {showCreate ? 'Close Form' : '+ Add Resource'}
            </button>
          )}
          {canBook && (
            <Link to="/book" className="btn btn--secondary">
              Book a Resource
            </Link>
          )}
        </div>
      </div>

      {error && <div className="alert alert--error" role="alert">{error}</div>}
      {message && <div className="alert alert--success" role="status">{message}</div>}

      {canManage && showCreate && (
        <SectionCard
          title="Add Room or Equipment"
          subtitle="Created resources appear immediately for booking in the selected office."
        >
          <form onSubmit={handleCreate} className="auth-form">
            <div className="form-row">
              <div className="form-field">
                <label htmlFor="new-res-office">Office</label>
                <select
                  id="new-res-office"
                  value={form.officeId}
                  onChange={(e) => setForm({ ...form, officeId: e.target.value })}
                  required
                >
                  <option value="">Select office...</option>
                  {manageableOffices.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.city} ({o.timezone})
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="new-res-type">Type</label>
                <select
                  id="new-res-type"
                  value={form.type}
                  onChange={(e) => setForm({ ...form, type: e.target.value })}
                >
                  <option value="ROOM">Room</option>
                  <option value="EQUIPMENT">Equipment</option>
                </select>
              </div>

              <div className="form-field">
                <label htmlFor="new-res-code">Code</label>
                <input
                  id="new-res-code"
                  type="text"
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  placeholder="RM-BLR-1"
                  required
                />
              </div>
            </div>

            <div className="form-row">
              <div className="form-field">
                <label htmlFor="new-res-name">Name</label>
                <input
                  id="new-res-name"
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Boardroom A or 3D Printer"
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="new-res-category">Category (optional)</label>
                <input
                  id="new-res-category"
                  type="text"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  placeholder="Meeting Room, Lab, Camera"
                />
              </div>

              <div className="form-field">
                <label htmlFor="new-res-location">Location (optional)</label>
                <input
                  id="new-res-location"
                  type="text"
                  value={form.location}
                  onChange={(e) => setForm({ ...form, location: e.target.value })}
                  placeholder="Floor 3, Wing B"
                />
              </div>
            </div>

            <div className="form-row">
              <div className="form-field">
                <label htmlFor="new-res-capacity">Capacity (optional)</label>
                <input
                  id="new-res-capacity"
                  type="number"
                  min={1}
                  value={form.capacity}
                  onChange={(e) => setForm({ ...form, capacity: e.target.value })}
                  placeholder="10"
                />
              </div>

              <div className="form-field">
                <label htmlFor="new-res-cleanup">Cleanup Buffer (minutes)</label>
                <input
                  id="new-res-cleanup"
                  type="number"
                  min={15}
                  max={240}
                  value={form.cleanupMinutes}
                  onChange={(e) =>
                    setForm({ ...form, cleanupMinutes: e.target.value })
                  }
                  required
                />
              </div>

              <div className="form-field">
                <label htmlFor="new-res-desc">Description (optional)</label>
                <input
                  id="new-res-desc"
                  type="text"
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                  placeholder="Display, conferencing, specs"
                />
              </div>
            </div>

            <label className="mode-chip">
              <input
                type="checkbox"
                checked={form.isRestricted}
                onChange={(e) =>
                  setForm({ ...form, isRestricted: e.target.checked })
                }
              />
              <span>Requires Site Manager approval (24-hour expiry)</span>
            </label>

            <div className="compact-list__actions">
              <button type="submit" className="btn btn--primary" disabled={submitting}>
                {submitting ? 'Creating...' : 'Create Resource'}
              </button>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setShowCreate(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        </SectionCard>
      )}

      <SectionCard title="Filter Resources">
        <div className="filter-bar">
          <div className="form-field">
            <label htmlFor="res-office">Office</label>
            <select
              id="res-office"
              value={officeId}
              onChange={(e) => setOfficeId(e.target.value)}
            >
              <option value="">All offices</option>
              {offices.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.city} ({o.timezone})
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="res-type">Type</label>
            <select
              id="res-type"
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              <option value="">All types</option>
              <option value="ROOM">Rooms</option>
              <option value="EQUIPMENT">Equipment</option>
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="res-approval">Approval</label>
            <select
              id="res-approval"
              value={isRestricted}
              onChange={(e) => setIsRestricted(e.target.value)}
            >
              <option value="">All</option>
              <option value="true">Approval Required</option>
              <option value="false">Instant Booking</option>
            </select>
          </div>

          <div className="form-field">
            <label htmlFor="res-search">Search</label>
            <input
              id="res-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, code, or location"
            />
          </div>
        </div>
      </SectionCard>

      {loading && <div className="status-card" role="status">Loading resources...</div>}

      <div className="resource-grid">
        {!loading && resources.length === 0 ? (
          <SectionCard title="Results">
            <EmptyState
              title="No matching resources"
              description={
                canManage
                  ? 'Click "+ Add Resource" above to add your first room or piece of equipment.'
                  : 'Try adjusting your filters or contact an Admin or Site Manager.'
              }
            />
          </SectionCard>
        ) : (
          resources.map((res) => {
            const canToggle =
              currentRole === 'ADMIN' ||
              (currentRole === 'SITE_MANAGER' &&
                (activeTenant?.assignedOfficeIds || []).includes(res.officeId));

            return (
              <SectionCard
                key={res.id}
                title={res.name}
                subtitle={`${res.type}${res.category ? ` · ${res.category}` : ''}${res.location ? ` · ${res.location}` : ''}`}
                action={<StatusBadge status={res.isActive ? 'CONFIRMED' : 'CANCELLED'} />}
              >
                <p className="compact-list__meta">
                  Code: {res.code}
                  {res.capacity ? ` · Capacity: ${res.capacity}` : ''}
                  {` · Cleanup: ${res.cleanupMinutes}m`}
                </p>
                {res.isRestricted && (
                  <p className="compact-list__meta">
                    <span className="status-badge status-badge--warning">
                      Approval Required
                    </span>
                  </p>
                )}
                <div className="compact-list__actions resource-card__cta">
                  {res.isActive && canBook && (
                    <Link
                      to={`/book?resourceId=${res.id}`}
                      className="btn btn--secondary btn--sm"
                    >
                      Check Availability &amp; Book
                    </Link>
                  )}
                  {canToggle && (
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      disabled={busyId === res.id}
                      onClick={() => handleToggleStatus(res)}
                    >
                      {busyId === res.id
                        ? 'Saving...'
                        : res.isActive
                          ? 'Deactivate'
                          : 'Activate'}
                    </button>
                  )}
                </div>
              </SectionCard>
            );
          })
        )}
      </div>
    </div>
  );
}
