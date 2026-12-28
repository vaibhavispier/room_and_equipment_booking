import { z } from 'zod';

export const signupSchema = z.object({
  email: z.string().trim().email('A valid email address is required'),
  password: z.string().min(8, 'Password must be at least 8 characters long').max(128),
  fullName: z.string().trim().min(1, 'Full name is required').max(150),
});

export const loginSchema = z.object({
  email: z.string().trim().email('A valid email address is required'),
  password: z.string().min(1, 'Password is required').max(128),
});

export const passwordResetSchema = z.object({
  email: z.string().trim().email('A valid email address is required'),
  redirectTo: z.string().url('redirectTo must be a valid URL').optional(),
});
