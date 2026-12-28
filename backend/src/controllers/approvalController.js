import {
  decideApproval,
  getApprovalById,
  listApprovals,
} from '../services/approvalService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getApprovals = asyncHandler(async (req, res) => {
  const approvals = await listApprovals({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    userId: req.auth.userId,
    filters: req.query,
  });
  res.status(200).json({ data: approvals, requestId: req.requestId });
});

export const getApproval = asyncHandler(async (req, res) => {
  const approval = await getApprovalById({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    userId: req.auth.userId,
    approvalId: req.params.id,
  });
  res.status(200).json({ data: approval, requestId: req.requestId });
});

export const postApproveRequest = asyncHandler(async (req, res) => {
  const approval = await decideApproval({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    approvalId: req.params.id,
    decision: 'APPROVE',
    reason: req.body.reason || null,
    requestId: req.requestId,
  });
  res.status(200).json({ data: approval, requestId: req.requestId });
});

export const postRejectRequest = asyncHandler(async (req, res) => {
  const approval = await decideApproval({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    approvalId: req.params.id,
    decision: 'REJECT',
    reason: req.body.reason,
    requestId: req.requestId,
  });
  res.status(200).json({ data: approval, requestId: req.requestId });
});
