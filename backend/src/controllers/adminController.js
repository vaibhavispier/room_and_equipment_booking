import {
  listInvitations,
  listMemberships,
  setMembershipOffices,
  updateMembership,
} from '../services/adminService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const putMembershipOffices = asyncHandler(async (req, res) => {
  const result = await setMembershipOffices({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    actorUserId: req.auth.userId,
    membershipId: req.params.id,
    officeIds: req.body.officeIds,
    requestId: req.requestId,
  });
  res.status(200).json({ data: result, requestId: req.requestId });
});

export const getMemberships = asyncHandler(async (req, res) => {
  const memberships = await listMemberships({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
  });
  res.status(200).json({ data: memberships, requestId: req.requestId });
});

export const patchMembership = asyncHandler(async (req, res) => {
  const membership = await updateMembership({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    actorUserId: req.auth.userId,
    membershipId: req.params.id,
    payload: req.body,
    requestId: req.requestId,
  });
  res.status(200).json({ data: membership, requestId: req.requestId });
});

export const getInvitations = asyncHandler(async (req, res) => {
  const invitations = await listInvitations({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
  });
  res.status(200).json({ data: invitations, requestId: req.requestId });
});
