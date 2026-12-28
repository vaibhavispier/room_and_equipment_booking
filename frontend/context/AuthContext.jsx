import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import {
  getCurrentSession,
  requestPasswordResetEmail,
  signInWithEmail,
  signOutSession,
  signUpWithEmail,
  subscribeToAuthChanges,
} from '../services/authService.js';
import { isSupabaseConfigured } from '../services/supabaseClient.js';

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;

    async function init() {
      try {
        const existingSession = await getCurrentSession();
        if (active) {
          setSession(existingSession);
        }
      } catch (err) {
        if (active) {
          setError(err?.message || 'Unable to restore session.');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    init();

    const unsubscribe = subscribeToAuthChanges((_event, nextSession) => {
      if (active) {
        setSession(nextSession || null);
        setLoading(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const login = useCallback(async ({ email, password }) => {
    setError(null);
    const data = await signInWithEmail({ email, password });
    setSession(data.session || null);
    return data;
  }, []);

  const signup = useCallback(async ({ email, password, fullName }) => {
    setError(null);
    const data = await signUpWithEmail({ email, password, fullName });
    if (data.session) {
      setSession(data.session);
    }
    return data;
  }, []);

  const logout = useCallback(async () => {
    setError(null);
    try {
      await signOutSession();
    } finally {
      setSession(null);
    }
  }, []);

  const resetPassword = useCallback(async ({ email, redirectTo }) => {
    setError(null);
    await requestPasswordResetEmail({ email, redirectTo });
  }, []);

  const clearError = useCallback(() => setError(null), []);

  const value = useMemo(
    () => ({
      session,
      user: session?.user || null,
      accessToken: session?.access_token || null,
      isAuthenticated: Boolean(session?.access_token),
      isConfigured: isSupabaseConfigured(),
      loading,
      error,
      login,
      signup,
      logout,
      resetPassword,
      clearError,
    }),
    [session, loading, error, login, signup, logout, resetPassword, clearError]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
