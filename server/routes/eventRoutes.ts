import { Router } from 'express';
import { Pool } from 'pg';
import { AppConfig } from '../config';
import { AuthenticatedRequest, createRequireAuth } from '../middleware/auth';
import { placeHold } from '../services/bookingService';
import {
  createEvent,
  getEventById,
  listEvents,
  reconcileEvent,
} from '../services/eventService';
import { asyncHandler } from './asyncHandler';

export function createEventRouter(pool: Pool, config: AppConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(config.jwtSecret);

  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (_req, res) => {
      const events = await listEvents(pool);
      res.status(200).json({ events });
    })
  );

  router.post(
    '/',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const body = req.body ?? {};
      const event = await createEvent(pool, {
        organizerId: req.user!.id,
        name: typeof body.name === 'string' ? body.name : '',
        description: typeof body.description === 'string' ? body.description : '',
        venue: typeof body.venue === 'string' ? body.venue : '',
        eventDate: typeof body.event_date === 'string' ? body.event_date : '',
        capacity: Number(body.capacity),
      });
      res.status(201).json({ event });
    })
  );

  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      const event = await getEventById(pool, String(req.params.id));
      res.status(200).json({ event });
    })
  );

  router.get(
    '/:id/reconcile',
    asyncHandler(async (req, res) => {
      const report = await reconcileEvent(pool, String(req.params.id));
      res.status(200).json(report);
    })
  );

  router.post(
    '/:id/holds',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const seats = Number(req.body?.seats);
      const result = await placeHold(pool, {
        eventId: String(req.params.id),
        userId: req.user!.id,
        seats,
        ttlSeconds: config.holdTtlSeconds,
      });
      res.status(201).json(result);
    })
  );

  return router;
}
