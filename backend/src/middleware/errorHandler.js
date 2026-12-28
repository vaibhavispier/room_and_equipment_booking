import { env } from '../config/env.js';

export function errorHandler(err, req, res, _next) {
  const statusCode =
    Number.isInteger(err.statusCode) && err.statusCode >= 400 && err.statusCode < 600
      ? err.statusCode
      : 500;

  const isInternal = statusCode >= 500;
  const code = err.code || (isInternal ? 'INTERNAL_ERROR' : 'REQUEST_ERROR');
  const message =
    isInternal && env.isProduction
      ? 'An unexpected internal error occurred.'
      : err.message || 'An unexpected error occurred.';

  const payload = {
    error: {
      code,
      message,
      details: Array.isArray(err.details) ? err.details : [],
      requestId: req.requestId || null,
    },
  };

  if (isInternal && env.nodeEnv !== 'test') {
    console.error(`[${req.requestId || 'no-req-id'}]`, err);
  }

  res.status(statusCode).json(payload);
}
