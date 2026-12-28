import { createClient } from '@supabase/supabase-js';
import { env } from './env.js';

let supabaseAdminClient = null;
let supabasePublicClient = null;

export function isSupabaseConfigured() {
  return Boolean(env.supabaseUrl && (env.supabaseAnonKey || env.supabaseServiceRoleKey));
}

export function getSupabasePublicClient() {
  if (!env.supabaseUrl || !env.supabaseAnonKey) {
    return null;
  }

  if (!supabasePublicClient) {
    supabasePublicClient = createClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  return supabasePublicClient;
}

/**
 * Creates a request-scoped Supabase client carrying the verified user's JWT
 * so all normal queries execute under PostgreSQL RLS as auth.uid().
 */
export function createUserSupabaseClient(accessToken) {
  if (!env.supabaseUrl || !env.supabaseAnonKey) {
    return null;
  }

  return createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

export function getSupabaseAdminClient() {
  if (!env.supabaseUrl || !env.supabaseServiceRoleKey) {
    return null;
  }

  if (!supabaseAdminClient) {
    supabaseAdminClient = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  return supabaseAdminClient;
}
