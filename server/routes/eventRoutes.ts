import { Router } from 'express';
import { Pool } from 'pg';
import { AppConfig } from '../config';
import { AuthenticatedRequest, createRequireAuth } from '../middleware/auth';
import { placeHold } from '../services/bookingService';
import {
  createEvent,
  getEventById,
  getEventSeatMap,
  listEvents,
  reconcileEvent,
  updateEventLiveStage,
} from '../services/eventService';
import {
  exportEventAttendeesCsv,
  joinEventWaitlist,
  runConcurrencyStressTest,
} from '../services/platformService';
import { asyncHandler } from './asyncHandler';

export function createEventRouter(pool: Pool, config: AppConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(config.jwtSecret);

  // Public discovery endpoints so visitors on Landing Page `/` can view live events & availability
  router.get(
    '/',
    asyncHandler(async (_req, res) => {
      const events = await listEvents(pool);
      res.status(200).json({ events });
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
    '/:id/seats',
    asyncHandler(async (req, res) => {
      const seatMap = await getEventSeatMap(pool, String(req.params.id));
      res.status(200).json(seatMap);
    })
  );

  router.post(
    '/',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const body = req.body ?? {};
      const event = await createEvent(pool, {
        organizerId: req.user!.id,
        name: typeof body.name === 'string' ? body.name : '',
        description: typeof body.description === 'string' ? body.description : '',
        venue: typeof body.venue === 'string' ? body.venue : '',
        city: typeof body.city === 'string' ? body.city : '',
        category: typeof body.category === 'string' ? body.category : 'General',
        priceInr: body.price_inr !== undefined ? Number(body.price_inr) : 0,
        eventDate: typeof body.event_date === 'string' ? body.event_date : '',
        capacity: Number(body.capacity),
        boardingPoints: Array.isArray(body.boarding_points) ? body.boarding_points : undefined,
        droppingPoints: Array.isArray(body.dropping_points) ? body.dropping_points : undefined,
        imageUrl:
          typeof body.image_url === 'string'
            ? body.image_url
            : typeof body.imageUrl === 'string'
              ? body.imageUrl
              : undefined,
      });
      res.status(201).json({ event });
    })
  );

  router.get(
    '/:id/reconcile',
    requireAuth,
    asyncHandler(async (req, res) => {
      const report = await reconcileEvent(pool, String(req.params.id));
      res.status(200).json(report);
    })
  );

  router.post(
    '/:id/holds',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const body = req.body ?? {};
      const seatLabels = Array.isArray(body.seat_labels)
        ? body.seat_labels
        : Array.isArray(body.seatLabels)
        ? body.seatLabels
        : undefined;
      const seats =
        body.seats !== undefined
          ? Number(body.seats)
          : Array.isArray(seatLabels)
          ? seatLabels.length
          : NaN;
      const boardingPoint =
        typeof body.boarding_point === 'string'
          ? body.boarding_point
          : typeof body.boardingPoint === 'string'
            ? body.boardingPoint
            : undefined;
      const droppingPoint =
        typeof body.dropping_point === 'string'
          ? body.dropping_point
          : typeof body.droppingPoint === 'string'
            ? body.droppingPoint
            : undefined;
      const result = await placeHold(pool, {
        eventId: String(req.params.id),
        userId: req.user!.id,
        seats,
        seatLabels,
        boardingPoint,
        droppingPoint,
        ttlSeconds: config.holdTtlSeconds,
      });
      res.status(201).json(result);
    })
  );

  router.post(
    '/:id/waitlist',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const body = req.body ?? {};
      const seatsRequested =
        body.seats_requested !== undefined
          ? Number(body.seats_requested)
          : body.seats !== undefined
            ? Number(body.seats)
            : 1;
      const result = await joinEventWaitlist(pool, {
        eventId: String(req.params.id),
        userId: req.user!.id,
        seatsRequested,
      });
      res.status(result.already_waiting ? 200 : 201).json(result);
    })
  );

  router.post(
    '/:id/stress-test',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const body = req.body ?? {};
      const concurrency =
        body.concurrency !== undefined ? Number(body.concurrency) : 25;
      const seatsPerRequest =
        body.seats_per_request !== undefined
          ? Number(body.seats_per_request)
          : body.seatsPerRequest !== undefined
            ? Number(body.seatsPerRequest)
            : 1;
      const autoRelease =
        typeof body.auto_release === 'boolean' ? body.auto_release : true;
      const report = await runConcurrencyStressTest(pool, {
        eventId: String(req.params.id),
        userId: req.user!.id,
        concurrency,
        seatsPerRequest,
        autoRelease,
      });
      res.status(200).json(report);
    })
  );

  router.get(
    '/:id/attendees.csv',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const result = await exportEventAttendeesCsv(pool, {
        eventId: String(req.params.id),
        organizerUserId: req.user!.id,
      });
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${result.filename}"`);
      res.status(200).send(result.csv);
    })
  );

  router.patch(
    '/:id/live-status',
    requireAuth,
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const body = req.body ?? {};
      const rawStage = body.stage_index !== undefined ? body.stage_index : body.stageIndex;
      const stageIndex =
        rawStage === null || rawStage === undefined || rawStage === '' ? null : Number(rawStage);
      const event = await updateEventLiveStage(pool, {
        eventId: String(req.params.id),
        organizerUserId: req.user!.id,
        stageIndex,
      });
      res.status(200).json({ event });
    })
  );

  return router;
}
