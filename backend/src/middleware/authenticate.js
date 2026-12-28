import { createUserSupabaseClient } from '../config/supabase.js';
import { verifyAccessToken } from '../services/authService.js';
import { AppError } from '../utils/AppError.js';

function extractBearerToken(req) {
  const header = req.get('Authorization');
  if (!header) {
    throw new AppError(401, 'MISSING_TOKEN', 'Authorization header is required.');
  }

  const parts = header.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1]) {
    throw new AppError(
      401,
      'INVALID_AUTH_HEADER',
      'Authorization header must use Bearer token format.'
    );
  }

  return parts[1];
}

export function createAuthenticateMiddleware({
  verifyToken = verifyAccessToken,
  buildUserClient = createUserSupabaseClient,
} = {}) {
  return async function authenticate(req, _res, next) {
    try {
      const token = extractBearerToken(req);
      const user = await verifyToken(token);

      req.auth = {
        userId: user.id,
        email: user.email || null,
        token,
        user,
      };
      req.supabaseUserClient = buildUserClient(token);

      next();
    } catch (err) {
      next(err);
    }
  };
}
