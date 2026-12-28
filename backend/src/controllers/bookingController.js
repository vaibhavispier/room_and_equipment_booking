import {
  cancelBooking,
  createBooking,
  getBookingById,
  listMyBookings,
  listTeamBookings,
  updateBooking,
} from '../services/bookingService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getTeamBookings = asyncHandler(async (req, res) => {
  const bookings = await listTeamBookings({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    filters: req.query,
  });

  res.status(200).json({ data: bookings, requestId: req.requestId });
});

export const postBooking = asyncHandler(async (req, res) => {
  const idempotencyKey = req.get('Idempotency-Key') || null;
  const booking = await createBooking({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    payload: req.body,
    idempotencyKey,
    requestId: req.requestId,
  });

  res.status(201).json({ data: booking, requestId: req.requestId });
});

export const getMyBookings = asyncHandler(async (req, res) => {
  const bookings = await listMyBookings({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    userId: req.auth.userId,
    filters: req.query,
  });

  res.status(200).json({ data: bookings, requestId: req.requestId });
});

export const getBooking = asyncHandler(async (req, res) => {
  const booking = await getBookingById({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    userId: req.auth.userId,
    bookingId: req.params.id,
  });

  res.status(200).json({ data: booking, requestId: req.requestId });
});

export const patchBooking = asyncHandler(async (req, res) => {
  const booking = await updateBooking({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    userId: req.auth.userId,
    bookingId: req.params.id,
    payload: req.body,
  });

  res.status(200).json({ data: booking, requestId: req.requestId });
});

export const postCancelBooking = asyncHandler(async (req, res) => {
  const booking = await cancelBooking({
    userClient: req.supabaseUserClient,
    tenantContext: req.tenantContext,
    bookingId: req.params.id,
    reason: req.body.reason || null,
    requestId: req.requestId,
  });

  res.status(200).json({ data: booking, requestId: req.requestId });
});
