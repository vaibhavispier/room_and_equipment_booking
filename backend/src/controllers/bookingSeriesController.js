import {
  createBookingSeries,
  getBookingSeriesById,
} from '../services/bookingSeriesService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const postBookingSeries = asyncHandler(async (req, res) => {
  const series = await createBookingSeries({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    payload: req.body,
    requestId: req.requestId,
  });

  res.status(201).json({ data: series, requestId: req.requestId });
});

export const getBookingSeries = asyncHandler(async (req, res) => {
  const series = await getBookingSeriesById({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    userId: req.auth.userId,
    seriesId: req.params.id,
  });

  res.status(200).json({ data: series, requestId: req.requestId });
});
