import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import { fetchMeContext } from '../services/authService.js';
import { useAuth } from '../hooks/useAuth.js';

const STORAGE_KEY = 'reb_active_tenant_id';

export const TenantContext = createContext(null);

function readStoredTenantId() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

function writeStoredTenantId(tenantId) {
  try {
    if (tenantId) {
      window.localStorage.setItem(STORAGE_KEY, tenantId);
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

/**
 * Fetches authoritative user profile, active company memberships, and live role
 * from GET /api/v1/me using the verified Supabase access token.
 * Frontend role values are for UX display ONLY — never relied upon for security.
 */
export function TenantProvider({ children }) {
  const { accessToken, isAuthenticated } = useAuth();
  const [selectedTenantId, setSelectedTenantId] = useState(readStoredTenantId);
  const [profile, setProfile] = useState(null);
  const [memberships, setMemberships] = useState([]);
  const [activeTenant, setActiveTenant] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const loadContext = useCallback(
    async (tenantIdOverride = undefined, signal = undefined) => {
      if (!accessToken) {
        setProfile(null);
        setMemberships([]);
        setActiveTenant(null);
        setError(null);
        setLoading(false);
        return;
      }

      const hint = tenantIdOverride !== undefined ? tenantIdOverride : selectedTenantId;
      setLoading(true);
      setError(null);

      try {
        const data = await fetchMeContext({ accessToken, tenantId: hint, signal });
        if (signal?.aborted) return;

        setProfile(data?.user || null);
        setMemberships(data?.memberships || []);
        setActiveTenant(data?.activeTenant || null);

        if (data?.activeTenant?.tenantId) {
          setSelectedTenantId(data.activeTenant.tenantId);
          writeStoredTenantId(data.activeTenant.tenantId);
        }
      } catch (err) {
        if (signal?.aborted) return;
        setActiveTenant(null);
        setError(err?.message || 'Unable to load organization context.');
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [accessToken, selectedTenantId]
  );

  useEffect(() => {
    if (!isAuthenticated) {
      setProfile(null);
      setMemberships([]);
      setActiveTenant(null);
      setError(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    loadContext(undefined, controller.signal);

    return () => controller.abort();
  }, [isAuthenticated, accessToken]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectTenant = useCallback(
    async (tenantId) => {
      setSelectedTenantId(tenantId);
      writeStoredTenantId(tenantId);
      await loadContext(tenantId);
    },
    [loadContext]
  );

  const refreshContext = useCallback(async () => {
    await loadContext(selectedTenantId);
  }, [loadContext, selectedTenantId]);

  const value = useMemo(
    () => ({
      profile,
      memberships,
      activeTenant,
      currentRole: activeTenant?.role || null,
      loading,
      error,
      selectTenant,
      refreshContext,
    }),
    [profile, memberships, activeTenant, loading, error, selectTenant, refreshContext]
  );

  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
}
