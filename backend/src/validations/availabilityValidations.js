import { z } from 'zod';

const MAX_AVAILABILITY_RANGE_MS = 31 * 24 * 60 * 60 * 1000; // 31 days max

const isoDateTimeSchema = z
  .string()
  .trim()
  .datetime({ offset: true, message: 'Must be an ISO-8601 timestamp with timezone offset (e.g. Z or +05:30)' });

export const availabilityQuerySchema = z
  .object({
    from: isoDateTimeSchema,
    to: isoDateTimeSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    const fromMs = Date.parse(data.from);
    const toMs = Date.parse(data.to);

    if (Number.isNaN(fromMs) || Number.isNaN(toMs)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'from and to must be valid timestamps.',
      });
      return;
    }

    if (toMs <= fromMs) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'to must be strictly after from.',
      });
      return;
    }

    if (toMs - fromMs > MAX_AVAILABILITY_RANGE_MS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['to'],
        message: 'Availability date range cannot exceed 31 days.',
      });
    }
  });
