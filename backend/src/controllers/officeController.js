import {
  createOffice,
  getOfficeById,
  listOffices,
  updateOffice,
} from '../services/officeService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getOffices = asyncHandler(async (req, res) => {
  const offices = await listOffices({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
  });
  res.status(200).json({ data: offices, requestId: req.requestId });
});

export const getOffice = asyncHandler(async (req, res) => {
  const office = await getOfficeById({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    officeId: req.params.id,
  });
  res.status(200).json({ data: office, requestId: req.requestId });
});

export const postOffice = asyncHandler(async (req, res) => {
  const office = await createOffice({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    payload: req.body,
  });
  res.status(201).json({ data: office, requestId: req.requestId });
});

export const patchOffice = asyncHandler(async (req, res) => {
  const office = await updateOffice({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    officeId: req.params.id,
    payload: req.body,
  });
  res.status(200).json({ data: office, requestId: req.requestId });
});
