import { z } from 'zod';

export const approvalIdParamSchema = z.object({
  id: z.string().uuid('Invalid approval UUID'),
});

export const listApprovalsQuerySchema = z.object({
  officeId: z.string().uuid().optional(),
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED']).optional(),
});

export const approveRequestSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const rejectRequestSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(2, 'Rejection reason is required (at least 2 characters).')
      .max(500),
  })
  .strict();
