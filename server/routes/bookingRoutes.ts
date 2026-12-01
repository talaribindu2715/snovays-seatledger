import { Router } from 'express';
import { Pool } from 'pg';
import { AppConfig } from '../config';
import { AuthenticatedRequest, createRequireAuth } from '../middleware/auth';
import {
  cancelBooking,
  cancelHold,
  confirmHold,
  getMyBookingsAndHolds,
} from '../services/bookingService';
import { asyncHandler } from './asyncHandler';

export function createBookingRouter(pool: Pool, config: AppConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(config.jwtSecret);

  router.use(requireAuth);

  router.post(
    '/holds/:holdId/confirm',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const headerKey = req.header('Idempotency-Key');
      const bodyKey = typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : '';
      const idempotencyKey = (headerKey ?? bodyKey ?? '').trim();

      const result = await confirmHold(pool, {
        holdId: String(req.params.holdId),
        userId: req.user!.id,
        idempotencyKey,
      });

      if (result.replayed) {
        res.setHeader('X-Idempotent-Replay', 'true');
      }
      res.status(result.status).json(result.body);
    })
  );

  router.post(
    '/holds/:holdId/cancel',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const result = await cancelHold(pool, {
        holdId: String(req.params.holdId),
        userId: req.user!.id,
      });
      res.status(result.status).json(result.body);
    })
  );

  router.post(
    '/bookings/:bookingId/cancel',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const result = await cancelBooking(pool, {
        bookingId: String(req.params.bookingId),
        userId: req.user!.id,
      });
      res.status(200).json(result);
    })
  );

  router.get(
    '/my-bookings',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const data = await getMyBookingsAndHolds(pool, req.user!.id);
      res.status(200).json(data);
    })
  );

  return router;
}
