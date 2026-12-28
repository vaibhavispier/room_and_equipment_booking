import { z } from 'zod';

const attributesSchema = z
  .record(z.union([z.string(), z.number(), z.boolean(), z.null()]))
  .refine((obj) => Object.keys(obj).length <= 30, {
    message: 'attributes may contain at most 30 keys',
  });

export const resourceIdParamSchema = z.object({
  id: z.string().uuid('Invalid resource UUID'),
});

export const listResourcesQuerySchema = z.object({
  officeId: z.string().uuid().optional(),
  type: z.enum(['ROOM', 'EQUIPMENT']).optional(),
  category: z.string().trim().min(1).max(64).optional(),
  isRestricted: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  search: z.string().trim().min(1).max(100).optional(),
});

export const createResourceSchema = z
  .object({
    officeId: z.string().uuid('officeId must be a valid UUID'),
    type: z.enum(['ROOM', 'EQUIPMENT']),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{2,32}$/, 'Code must be 2-32 uppercase letters, digits, _ or -'),
    name: z.string().trim().min(2).max(150),
    description: z.string().trim().max(500).nullable().optional(),
    capacity: z.number().int().positive().max(10000).nullable().optional(),
    location: z.string().trim().max(150).nullable().optional(),
    category: z.string().trim().max(64).nullable().optional(),
    isRestricted: z.boolean().optional().default(false),
    cleanupMinutes: z.number().int().min(15).max(240).optional().default(15),
    attributes: attributesSchema.optional().default({}),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export const updateResourceSchema = z
  .object({
    officeId: z.string().uuid().optional(),
    name: z.string().trim().min(2).max(150).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    capacity: z.number().int().positive().max(10000).nullable().optional(),
    location: z.string().trim().max(150).nullable().optional(),
    category: z.string().trim().max(64).nullable().optional(),
    isRestricted: z.boolean().optional(),
    cleanupMinutes: z.number().int().min(15).max(240).optional(),
    attributes: attributesSchema.optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const updateResourceStatusSchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();
