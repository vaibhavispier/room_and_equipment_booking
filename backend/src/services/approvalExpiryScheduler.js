import { runApprovalExpirySweep } from './approvalService.js';

const DEFAULT_INTERVAL_MS = 60 * 1000; // Every 1 minute

/**
 * Starts a non-overlapping periodic sweep to expire pending approvals past 24 hours.
 * Intended to complement optional Supabase pg_cron scheduling.
 */
export function startApprovalExpiryScheduler({
  intervalMs = DEFAULT_INTERVAL_MS,
  sweepFn = runApprovalExpirySweep,
  logger = console,
} = {}) {
  let running = false;

  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const result = await sweepFn();
      if (!result.skipped && result.expiredCount > 0) {
        logger.info(`[approval-expiry] Expired ${result.expiredCount} pending approval(s).`);
      }
    } catch (err) {
      logger.error('[approval-expiry] Sweep failed:', err?.message || err);
    } finally {
      running = false;
    }
  }, intervalMs);

  // Do not keep Node event loop alive solely for this timer during shutdown/tests
  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  return function stopScheduler() {
    clearInterval(timer);
  };
}
