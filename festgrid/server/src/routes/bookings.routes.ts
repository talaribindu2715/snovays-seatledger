import { Router } from 'express';
import { Pool } from 'pg';
import { z } from 'zod';
import { EnvConfig } from '../config/env.js';
import { AuthenticatedRequest, createRequireAuth } from '../middleware/auth.js';
import { cancelBooking, createBooking, getMyBookings } from '../services/bookingService.js';
import { asyncHandler } from '../utils/errors.js';

const createBookingSchema = z.object({
  eventId: z.string().uuid('Valid eventId UUID is required'),
  quantity: z.coerce.number().int().min(1).max(50),
});

export function createBookingsRouter(pool: Pool, env: EnvConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(pool, env.JWT_SECRET);

  router.use(requireAuth);

  router.post(
    '/',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const input = createBookingSchema.parse(req.body ?? {});
      const result = await createBooking(pool, req.user!.id, input.eventId, input.quantity);
      res.status(201).json(result);
    })
  );

  router.get(
    '/me',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const bookings = await getMyBookings(pool, req.user!.id);
      res.status(200).json({ bookings });
    })
  );

  router.post(
    '/:id/cancel',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const result = await cancelBooking(pool, String(req.params.id), req.user!);
      res.status(200).json(result);
    })
  );

  return router;
}
