import { useCallback, useEffect, useState } from 'react';
import { getResourceAvailability } from '../services/resourceService.js';

export function useAvailability({ accessToken, tenantId, resourceId, from, to }) {
  const [availability, setAvailability] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  const refresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (!accessToken || !tenantId || !resourceId || !from || !to) {
      setAvailability(null);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError('');

    getResourceAvailability({
      accessToken,
      tenantId,
      resourceId,
      from,
      to,
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted) {
          setAvailability(data);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setAvailability(null);
          setError(err?.message || 'Unable to load availability.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [accessToken, tenantId, resourceId, from, to, refreshTick]);

  return { availability, loading, error, refresh };
}
