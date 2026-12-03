import { Router } from 'express';
import { Pool } from 'pg';
import { z } from 'zod';
import { EnvConfig } from '../config/env.js';
import { AuthenticatedRequest, createRequireAuth, requireRole } from '../middleware/auth.js';
import {
  listMyTransfers,
  listOrganizerTransfers,
  requestTransfer,
  reviewTransfer,
} from '../services/transferService.js';
import { asyncHandler } from '../utils/errors.js';

const requestTransferSchema = z.object({
  bookingId: z.string().uuid('Valid bookingId UUID is required'),
  toUserEmail: z.string().trim().email('Valid recipient email is required'),
});

const reviewTransferSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
});

export function createTransfersRouter(pool: Pool, env: EnvConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(pool, env.JWT_SECRET);

  router.use(requireAuth);

  router.post(
    '/',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const input = requestTransferSchema.parse(req.body ?? {});
      const transfer = await requestTransfer(pool, req.user!.id, input.bookingId, input.toUserEmail);
      res.status(201).json({ transfer });
    })
  );

  router.get(
    '/me',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const transfers = await listMyTransfers(pool, req.user!.id);
      res.status(200).json({ transfers });
    })
  );

  router.get(
    '/organizer',
    requireRole('ORGANIZER', 'ADMIN'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const transfers = await listOrganizerTransfers(pool, req.user!);
      res.status(200).json({ transfers });
    })
  );

  router.post(
    '/:id/review',
    requireRole('ORGANIZER', 'ADMIN'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const { decision } = reviewTransferSchema.parse(req.body ?? {});
      const result = await reviewTransfer(pool, String(req.params.id), req.user!, decision);
      res.status(200).json(result);
    })
  );

  return router;
}
