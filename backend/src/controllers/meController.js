import { asyncHandler } from '../utils/asyncHandler.js';

export const getMe = asyncHandler(async (req, res) => {
  res.status(200).json({
    data: req.me,
    requestId: req.requestId,
  });
});
