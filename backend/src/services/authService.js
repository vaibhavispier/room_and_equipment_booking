import {
  createUserSupabaseClient,
  getSupabasePublicClient,
} from '../config/supabase.js';
import { AppError } from '../utils/AppError.js';

function requirePublicClient(providedClient) {
  const client = providedClient || getSupabasePublicClient();
  if (!client) {
    throw new AppError(
      503,
      'AUTH_UNAVAILABLE',
      'Supabase Auth is not configured on the server.'
    );
  }
  return client;
}

/**
 * Verifies a JWT access token strictly via Supabase Auth (never decode-only).
 */
export async function verifyAccessToken(token, supabaseClient) {
  const client = requirePublicClient(supabaseClient);
  const { data, error } = await client.auth.getUser(token);

  if (error || !data?.user?.id) {
    const rawMsg = (error?.message || '').toLowerCase();
    const isExpired = rawMsg.includes('expired');
    throw new AppError(
      401,
      isExpired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
      isExpired
        ? 'Access token has expired.'
        : 'Invalid or unverifiable access token.'
    );
  }

  return data.user;
}

export async function signUpUser({ email, password, fullName }, supabaseClient) {
  const client = requirePublicClient(supabaseClient);
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName },
    },
  });

  if (error) {
    throw new AppError(
      error.status === 422 || error.status === 400 ? 400 : 409,
      'SIGNUP_FAILED',
      error.message || 'Unable to complete sign-up.'
    );
  }

  return {
    user: data.user
      ? { id: data.user.id, email: data.user.email, fullName }
      : null,
    session: data.session
      ? {
          accessToken: data.session.access_token,
          refreshToken: data.session.refresh_token,
          expiresAt: data.session.expires_at,
        }
      : null,
  };
}

export async function loginUser({ email, password }, supabaseClient) {
  const client = requirePublicClient(supabaseClient);
  const { data, error } = await client.auth.signInWithPassword({ email, password });

  if (error || !data?.session || !data?.user) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  return {
    user: {
      id: data.user.id,
      email: data.user.email,
      fullName: data.user.user_metadata?.full_name || null,
    },
    session: {
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      expiresAt: data.session.expires_at,
    },
  };
}

export async function logoutUser(accessToken, supabaseClient) {
  const client = supabaseClient || createUserSupabaseClient(accessToken);
  if (!client) {
    throw new AppError(
      503,
      'AUTH_UNAVAILABLE',
      'Supabase Auth is not configured on the server.'
    );
  }

  const { error } = await client.auth.signOut({ scope: 'local' });
  if (error) {
    throw new AppError(500, 'LOGOUT_FAILED', 'Unable to revoke session.');
  }

  return { loggedOut: true };
}

export async function requestPasswordReset({ email, redirectTo }, supabaseClient) {
  const client = requirePublicClient(supabaseClient);
  const options = redirectTo ? { redirectTo } : undefined;
  const { error } = await client.auth.resetPasswordForEmail(email, options);

  if (error) {
    throw new AppError(400, 'PASSWORD_RESET_FAILED', error.message || 'Unable to send reset email.');
  }

  // Generic message to prevent email enumeration
  return {
    message: 'If an account matches that email, a password reset link has been sent.',
  };
}
