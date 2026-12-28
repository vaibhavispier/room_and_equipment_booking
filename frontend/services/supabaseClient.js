import { createClient } from '@supabase/supabase-js';
import { ENV } from '../utils/env.js';

let client = null;

export function getSupabaseClient() {
  if (!ENV.supabaseUrl || !ENV.supabasePublishableKey) {
    return null;
  }

  if (!client) {
    client = createClient(ENV.supabaseUrl, ENV.supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }

  return client;
}

export function isSupabaseConfigured() {
  return Boolean(ENV.supabaseUrl && ENV.supabasePublishableKey);
}
