import { apiRequest } from './apiClient.js';
import { getSupabaseClient } from './supabaseClient.js';

function requireSupabase() {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error(
      'Supabase Auth is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in frontend/.env.'
    );
  }
  return client;
}

export async function getCurrentSession() {
  const client = getSupabaseClient();
  if (!client) return null;

  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  return data.session || null;
}

export function subscribeToAuthChanges(callback) {
  const client = getSupabaseClient();
  if (!client) {
    return () => {};
  }

  const { data } = client.auth.onAuthStateChange((event, session) => {
    callback(event, session);
  });

  return () => {
    data?.subscription?.unsubscribe();
  };
}

export async function signInWithEmail({ email, password }) {
  const client = requireSupabase();
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signUpWithEmail({ email, password, fullName }) {
  const client = requireSupabase();
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName },
    },
  });
  if (error) throw error;
  return data;
}

export async function signOutSession() {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client.auth.signOut({ scope: 'local' });
  if (error) throw error;
}

export async function requestPasswordResetEmail({ email, redirectTo }) {
  const client = requireSupabase();
  const options = redirectTo ? { redirectTo } : undefined;
  const { error } = await client.auth.resetPasswordForEmail(email, options);
  if (error) throw error;
}

export async function fetchMeContext({ accessToken, tenantId = null, signal } = {}) {
  const response = await apiRequest('/v1/me', {
    method: 'GET',
    accessToken,
    tenantId,
    signal,
  });
  return response?.data || null;
}
