import { Router } from 'express';
import { Pool } from 'pg';
import { z } from 'zod';
import { EnvConfig } from '../config/env.js';
import { AuthenticatedRequest, createRequireAuth, requireRole } from '../middleware/auth.js';
import { listRecentCheckIns, verifyAndCheckIn } from '../services/checkinService.js';
import { asyncHandler } from '../utils/errors.js';

const verifySchema = z.object({
  passCode: z.string().trim().min(3, 'Pass code is required'),
});

export function createCheckInRouter(pool: Pool, env: EnvConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(pool, env.JWT_SECRET);

  router.use(requireAuth, requireRole('ORGANIZER', 'ADMIN'));

  router.post(
    '/verify',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const { passCode } = verifySchema.parse(req.body ?? {});
      const result = await verifyAndCheckIn(pool, passCode, req.user!);
      res.status(200).json({ pass: result });
    })
  );

  router.get(
    '/recent',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const checkins = await listRecentCheckIns(pool, req.user!);
      res.status(200).json({ checkins });
    })
  );

  return router;
}
