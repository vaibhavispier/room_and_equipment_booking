import { env } from '../config/env.js';
import { isSupabaseConfigured } from '../config/supabase.js';

export async function getHealthStatus() {
  return {
    status: 'ok',
    service: 'room-and-equipment-booking-api',
    environment: env.nodeEnv,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    supabaseConfigured: isSupabaseConfigured(),
  };
}
