import { ENV } from '../utils/env.js';

export class ApiError extends Error {
  constructor(status, code, message, details = [], requestId = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

/**
 * Lightweight REST API client targeting the Express backend.
 * Always attaches the verified Supabase access token when provided.
 * X-Tenant-Id is sent solely as a company selection hint (never trusted by backend).
 */
export async function apiRequest(
  path,
  {
    method = 'GET',
    body = undefined,
    accessToken = null,
    tenantId = null,
    idempotencyKey = null,
    headers = {},
    signal = undefined,
  } = {}
) {
  const reqHeaders = {
    Accept: 'application/json',
    ...headers,
  };

  if (body !== undefined) {
    reqHeaders['Content-Type'] = 'application/json';
  }
  if (accessToken) {
    reqHeaders.Authorization = `Bearer ${accessToken}`;
  }
  if (tenantId) {
    reqHeaders['X-Tenant-Id'] = tenantId;
  }
  if (idempotencyKey) {
    reqHeaders['Idempotency-Key'] = idempotencyKey;
  }

  const url = `${ENV.apiBaseUrl.replace(/\/$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
  const response = await fetch(url, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });

  const text = await response.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  if (!response.ok) {
    const err = json?.error;
    throw new ApiError(
      response.status,
      err?.code || 'REQUEST_FAILED',
      err?.message || `Request failed with status ${response.status}`,
      err?.details || [],
      err?.requestId || response.headers.get('x-request-id') || null
    );
  }

  return json;
}
