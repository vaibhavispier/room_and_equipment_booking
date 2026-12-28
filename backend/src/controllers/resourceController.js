import { getResourceAvailability } from '../services/availabilityService.js';
import {
  createResource,
  getResourceById,
  listResources,
  setResourceStatus,
  updateResource,
} from '../services/resourceService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getAvailability = asyncHandler(async (req, res) => {
  const result = await getResourceAvailability({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    userId: req.auth.userId,
    resourceId: req.params.id,
    from: req.query.from,
    to: req.query.to,
  });
  res.status(200).json({ data: result, requestId: req.requestId });
});

export const getResources = asyncHandler(async (req, res) => {
  const resources = await listResources({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    filters: req.query,
  });
  res.status(200).json({ data: resources, requestId: req.requestId });
});

export const getResource = asyncHandler(async (req, res) => {
  const resource = await getResourceById({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    resourceId: req.params.id,
  });
  res.status(200).json({ data: resource, requestId: req.requestId });
});

export const postResource = asyncHandler(async (req, res) => {
  const resource = await createResource({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    payload: req.body,
  });
  res.status(201).json({ data: resource, requestId: req.requestId });
});

export const patchResource = asyncHandler(async (req, res) => {
  const resource = await updateResource({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    resourceId: req.params.id,
    payload: req.body,
  });
  res.status(200).json({ data: resource, requestId: req.requestId });
});

export const patchResourceStatus = asyncHandler(async (req, res) => {
  const resource = await setResourceStatus({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    resourceId: req.params.id,
    isActive: req.body.isActive,
  });
  res.status(200).json({ data: resource, requestId: req.requestId });
});
