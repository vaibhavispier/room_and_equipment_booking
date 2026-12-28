import { useEffect, useState } from 'react';
import EmptyState from '../../components/EmptyState.jsx';
import SectionCard from '../../components/SectionCard.jsx';
import StatusBadge from '../../components/StatusBadge.jsx';
import { useAuth } from '../../hooks/useAuth.js';
import { useTenant } from '../../hooks/useTenant.js';
import { createOffice, listOffices } from '../../services/adminService.js';

export default function OfficesPage() {
  const { accessToken } = useAuth();
  const { activeTenant, currentRole } = useTenant();
  const isAdmin = currentRole === 'ADMIN';

  const [offices, setOffices] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [form, setForm] = useState({
    code: '',
    name: '',
    city: '',
    country: '',
    timezone: 'Asia/Kolkata',
  });

  async function load(signal) {
    if (!accessToken || !activeTenant?.tenantId) return;
    setLoading(true);
    setError('');
    try {
      const rows = await listOffices({
        accessToken,
        tenantId: activeTenant.tenantId,
        signal,
      });
      if (!signal?.aborted) setOffices(rows);
    } catch (err) {
      if (!signal?.aborted) setError(err?.message || 'Unable to load offices.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [accessToken, activeTenant?.tenantId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleCreate(event) {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await createOffice({
        accessToken,
        tenantId: activeTenant.tenantId,
        payload: { ...form, code: form.code.trim().toUpperCase() },
      });
      setMessage('Office created.');
      setForm({ code: '', name: '', city: '', country: '', timezone: 'Asia/Kolkata' });
      await load();
    } catch (err) {
      setError(err?.message || 'Unable to create office.');
    }
  }

  return (
    <div className="dash-page">
      <div className="dash-page__header">
        <div>
          <h1 className="dash-page__title">Offices</h1>
          <p className="dash-page__subtitle">Bengaluru, London, and New York locations with IANA time zones.</p>
        </div>
      </div>

      {error && <div className="alert alert--error" role="alert">{error}</div>}
      {message && <div className="alert alert--success" role="status">{message}</div>}
      {loading && <div className="status-card" role="status">Loading offices...</div>}

      <div className="dash-grid">
        <SectionCard title="Company Offices">
          {!loading && offices.length === 0 ? (
            <EmptyState
              title="No offices loaded"
              description="Connect your Supabase backend to view tenant office locations."
            />
          ) : (
            <ul className="compact-list">
              {offices.map((office) => (
                <li key={office.id} className="compact-list__item">
                  <div>
                    <p className="compact-list__title">{office.name} ({office.code})</p>
                    <p className="compact-list__meta">
                      {office.city}, {office.country} · {office.timezone}
                    </p>
                  </div>
                  <StatusBadge status={office.isActive ? 'CONFIRMED' : 'CANCELLED'} />
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        {isAdmin && (
          <SectionCard title="Add Office" subtitle="Admin only">
            <form onSubmit={handleCreate} className="auth-form">
              <div className="form-row">
                <div className="form-field">
                  <label htmlFor="off-code">Code</label>
                  <input id="off-code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="BLR" required />
                </div>
                <div className="form-field">
                  <label htmlFor="off-tz">Time Zone</label>
                  <select id="off-tz" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })}>
                    <option value="Asia/Kolkata">Asia/Kolkata</option>
                    <option value="Europe/London">Europe/London</option>
                    <option value="America/New_York">America/New_York</option>
                  </select>
                </div>
              </div>
              <div className="form-field">
                <label htmlFor="off-name">Office Name</label>
                <input id="off-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
              </div>
              <div className="form-row">
                <div className="form-field">
                  <label htmlFor="off-city">City</label>
                  <input id="off-city" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} required />
                </div>
                <div className="form-field">
                  <label htmlFor="off-country">Country</label>
                  <input id="off-country" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} required />
                </div>
              </div>
              <button type="submit" className="btn btn--primary">Create Office</button>
            </form>
          </SectionCard>
        )}
      </div>
    </div>
  );
}
