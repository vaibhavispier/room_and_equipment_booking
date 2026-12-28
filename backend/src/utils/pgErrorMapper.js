import { AppError } from './AppError.js';

/**
 * Maps PostgreSQL / Supabase RPC error codes into clear HTTP 4xx/5xx AppErrors.
 */
export function mapBookingDbError(error) {
  if (error instanceof AppError) {
    return error;
  }

  const code = error?.code || '';
  const message = error?.message || 'Database operation failed.';
  const lower = message.toLowerCase();

  if (code === '23P01') {
    return new AppError(
      409,
      'BOOKING_CONFLICT',
      'The requested time slot (including the 15-minute cleanup interval) conflicts with an existing booking.'
    );
  }

  if (code === '23505') {
    return new AppError(
      409,
      'DUPLICATE_BOOKING',
      'A duplicate booking or idempotency key conflict occurred.'
    );
  }

  if (code === 'P0002') {
    return new AppError(404, 'NOT_FOUND', message);
  }

  if (code === '42501') {
    return new AppError(403, 'FORBIDDEN', message);
  }

  if (code === '22007') {
    return new AppError(422, 'NONEXISTENT_LOCAL_TIME', message);
  }

  if (code === '22023' || code === '22P02') {
    return new AppError(400, 'VALIDATION_ERROR', message);
  }

  if (code === 'P0001') {
    if (lower.includes('quota')) {
      return new AppError(422, 'QUOTA_EXCEEDED', message);
    }
    if (lower.includes('expired')) {
      return new AppError(409, 'APPROVAL_EXPIRED', message);
    }
    if (lower.includes('transition')) {
      return new AppError(409, 'INVALID_STATE_TRANSITION', message);
    }
    return new AppError(409, 'BOOKING_RULE_VIOLATION', message);
  }

  console.error('[pgErrorMapper] Unmapped database error:', {
    code,
    message,
    details: error?.details || null,
    hint: error?.hint || null,
  });

  return new AppError(500, 'BOOKING_DB_ERROR', 'Unable to process booking request.');
}
