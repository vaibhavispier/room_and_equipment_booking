import { z } from 'zod';

const isoDateTimeSchema = z
  .string()
  .trim()
  .datetime({
    offset: true,
    message: 'Must be an ISO-8601 timestamp with timezone offset (e.g. Z or +05:30)',
  });

export const bookingIdParamSchema = z.object({
  id: z.string().uuid('Invalid booking UUID'),
});

export const createBookingSchema = z
  .object({
    resourceId: z.string().uuid('resourceId must be a valid UUID'),
    title: z.string().trim().min(2, 'Title must be at least 2 characters').max(150),
    notes: z.string().trim().max(1000).nullable().optional(),
    startAt: isoDateTimeSchema,
    endAt: isoDateTimeSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (Date.parse(data.endAt) <= Date.parse(data.startAt)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endAt'],
        message: 'endAt must be strictly after startAt.',
      });
    }
  });

export const updateBookingSchema = z
  .object({
    title: z.string().trim().min(2).max(150).optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field (title or notes) must be provided for update.',
  });

export const cancelBookingSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const listMyBookingsQuerySchema = z.object({
  officeId: z.string().uuid().optional(),
  status: z
    .enum(['PENDING_APPROVAL', 'CONFIRMED', 'REJECTED', 'CANCELLED', 'EXPIRED'])
    .optional(),
  from: isoDateTimeSchema.optional(),
  to: isoDateTimeSchema.optional(),
});
