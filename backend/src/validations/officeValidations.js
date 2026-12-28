import { z } from 'zod';

export function isValidIanaTimezone(tz) {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const uuidParamSchema = z.object({
  id: z.string().uuid('Invalid UUID identifier'),
});

export const createOfficeSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{2,16}$/, 'Code must be 2-16 uppercase letters, digits, _ or -'),
    name: z.string().trim().min(2).max(120),
    city: z.string().trim().min(2).max(100),
    country: z.string().trim().min(2).max(100),
    timezone: z
      .string()
      .trim()
      .refine(isValidIanaTimezone, 'timezone must be a valid IANA time zone'),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export const updateOfficeSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    city: z.string().trim().min(2).max(100).optional(),
    country: z.string().trim().min(2).max(100).optional(),
    timezone: z
      .string()
      .trim()
      .refine(isValidIanaTimezone, 'timezone must be a valid IANA time zone')
      .optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });
