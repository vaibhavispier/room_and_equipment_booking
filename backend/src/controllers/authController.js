import {
  loginUser,
  logoutUser,
  requestPasswordReset,
  signUpUser,
} from '../services/authService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export function createAuthController({
  signUp = signUpUser,
  login = loginUser,
  logout = logoutUser,
  resetPassword = requestPasswordReset,
} = {}) {
  return {
    signup: asyncHandler(async (req, res) => {
      const result = await signUp(req.body);
      res.status(201).json({ data: result, requestId: req.requestId });
    }),

    login: asyncHandler(async (req, res) => {
      const result = await login(req.body);
      res.status(200).json({ data: result, requestId: req.requestId });
    }),

    logout: asyncHandler(async (req, res) => {
      const result = await logout(req.auth.token, req.supabaseUserClient);
      res.status(200).json({ data: result, requestId: req.requestId });
    }),

    passwordReset: asyncHandler(async (req, res) => {
      const result = await resetPassword(req.body);
      res.status(200).json({ data: result, requestId: req.requestId });
    }),
  };
}
