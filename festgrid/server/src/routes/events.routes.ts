import { Router } from 'express';
import { Pool } from 'pg';
import { z } from 'zod';
import { EnvConfig } from '../config/env.js';
import {
  AuthenticatedRequest,
  createOptionalAuth,
  createRequireAuth,
  requireRole,
} from '../middleware/auth.js';
import { getEventBookings } from '../services/bookingService.js';
import {
  createEvent,
  getEventById,
  listManageableEvents,
  listPublishedEvents,
  updateEvent,
} from '../services/eventService.js';
import { asyncHandler } from '../utils/errors.js';

const createEventSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(120),
  description: z.string().trim().max(2000).default(''),
  category: z.enum(['Tech', 'Cultural', 'Workshop', 'Sports']),
  venue: z.string().trim().min(2, 'Venue is required').max(160),
  eventDate: z.string().min(1, 'Event date is required'),
  totalCapacity: z.coerce.number().int().min(1).max(100000),
  maxPerUser: z.coerce.number().int().min(1).max(50).default(4),
  passLabel: z.string().trim().min(1).max(80).default('General Pass'),
  status: z.enum(['DRAFT', 'PUBLISHED', 'CANCELLED']).default('PUBLISHED'),
});

const updateEventSchema = createEventSchema.partial();

export function createEventsRouter(pool: Pool, env: EnvConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(pool, env.JWT_SECRET);
  const optionalAuth = createOptionalAuth(pool, env.JWT_SECRET);

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const category = typeof req.query.category === 'string' ? req.query.category : undefined;
      const availableOnly = req.query.availableOnly === 'true';
      const events = await listPublishedEvents(pool, { search, category, availableOnly });
      res.status(200).json({ events });
    })
  );

  router.get(
    '/manage',
    requireAuth,
    requireRole('ORGANIZER', 'ADMIN'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const events = await listManageableEvents(pool, req.user!);
      res.status(200).json({ events });
    })
  );

  router.get(
    '/:id',
    optionalAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const event = await getEventById(pool, String(req.params.id), req.user);
      res.status(200).json({ event });
    })
  );

  router.get(
    '/:id/bookings',
    requireAuth,
    requireRole('ORGANIZER', 'ADMIN'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const bookings = await getEventBookings(pool, String(req.params.id), req.user!);
      res.status(200).json({ bookings });
    })
  );

  router.post(
    '/',
    requireAuth,
    requireRole('ORGANIZER', 'ADMIN'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const input = createEventSchema.parse(req.body ?? {});
      const event = await createEvent(pool, req.user!.id, input);
      res.status(201).json({ event });
    })
  );

  router.patch(
    '/:id',
    requireAuth,
    requireRole('ORGANIZER', 'ADMIN'),
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const input = updateEventSchema.parse(req.body ?? {});
      const event = await updateEvent(pool, String(req.params.id), req.user!, input);
      res.status(200).json({ event });
    })
  );

  return router;
}
