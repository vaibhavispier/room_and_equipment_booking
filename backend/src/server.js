import app from './app.js';
import { env } from './config/env.js';
import { getSupabaseAdminClient } from './config/supabase.js';
import { startApprovalExpiryScheduler } from './services/approvalExpiryScheduler.js';

let stopExpiryScheduler = null;

const server = app.listen(env.port, () => {
  console.log(
    `Room & Equipment Booking API listening on http://localhost:${env.port} (${env.nodeEnv})`
  );

  if (getSupabaseAdminClient()) {
    stopExpiryScheduler = startApprovalExpiryScheduler();
  }
});

function shutdown(signal) {
  console.log(`Received ${signal}. Shutting down gracefully...`);
  if (stopExpiryScheduler) {
    stopExpiryScheduler();
  }
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
