import { z } from 'zod';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function daysBetween(startDate, endDate) {
  const [y1, m1, d1] = startDate.split('-').map(Number);
  const [y2, m2, d2] = endDate.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export const seriesIdParamSchema = z.object({
  id: z.string().uuid('Invalid booking series UUID'),
});

export const createBookingSeriesSchema = z
  .object({
    resourceId: z.string().uuid('resourceId must be a valid UUID'),
    title: z.string().trim().min(2).max(150),
    notes: z.string().trim().max(1000).nullable().optional(),
    frequency: z.enum(['DAILY', 'WEEKLY']),
    intervalCount: z.number().int().min(1).max(12).optional().default(1),
    daysOfWeek: z.array(z.number().int().min(1).max(7)).min(1).max(7).nullable().optional(),
    localStartDate: z.string().regex(DATE_RE, 'localStartDate must use YYYY-MM-DD format'),
    localEndDate: z.string().regex(DATE_RE, 'localEndDate must use YYYY-MM-DD format'),
    localStartTime: z.string().regex(TIME_RE, 'localStartTime must use HH:mm format'),
    localEndTime: z.string().regex(TIME_RE, 'localEndTime must use HH:mm format'),
  })
  .strict()
  .superRefine((data, ctx) => {
    const span = daysBetween(data.localStartDate, data.localEndDate);
    if (span < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['localEndDate'],
        message: 'localEndDate must be on or after localStartDate.',
      });
    } else if (span > 83) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['localEndDate'],
        message: 'Recurring series cannot exceed 12 weeks (84 days inclusive).',
      });
    }

    if (data.localEndTime <= data.localStartTime) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['localEndTime'],
        message: 'localEndTime must be strictly after localStartTime.',
      });
    }

    if (data.frequency === 'WEEKLY') {
      if (!data.daysOfWeek || data.daysOfWeek.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['daysOfWeek'],
          message: 'daysOfWeek (ISO 1..7) is required for WEEKLY recurrence.',
        });
      }
    } else if (data.daysOfWeek && data.daysOfWeek.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['daysOfWeek'],
        message: 'daysOfWeek must be omitted or null for DAILY recurrence.',
      });
    }
  });
