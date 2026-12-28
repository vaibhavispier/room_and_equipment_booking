import { z } from 'zod';

export const membershipIdParamSchema = z.object({
  id: z.string().uuid('Invalid membership UUID'),
});

export const updateMembershipSchema = z
  .object({
    role: z
      .enum(['MEMBER', 'TEAM_LEAD', 'SITE_MANAGER', 'ADMIN', 'AUDITOR'])
      .optional(),
    status: z.enum(['ACTIVE', 'INVITED', 'SUSPENDED']).optional(),
  })
  .strict()
  .refine((data) => data.role !== undefined || data.status !== undefined, {
    message: 'Provide at least role or status to update.',
  });

export const updateMembershipOfficesSchema = z
  .object({
    officeIds: z.array(z.string().uuid('Each officeId must be a valid UUID')).max(50),
  })
  .strict();
