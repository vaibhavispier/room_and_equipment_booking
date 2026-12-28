import { getHealthStatus } from '../services/healthService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const getHealth = asyncHandler(async (req, res) => {
  const health = await getHealthStatus();
  res.status(200).json({
    data: health,
    requestId: req.requestId,
  });
});
