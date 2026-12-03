import { Router } from 'express';
import { Pool } from 'pg';
import { AppConfig } from '../config';
import { AuthenticatedRequest, createRequireAuth } from '../middleware/auth';
import {
  cancelBooking,
  cancelHold,
  checkInTicket,
  confirmHold,
  getBookingEmailContext,
  getMyBookingsAndHolds,
  transferBooking,
} from '../services/bookingService';
import {
  getMyWaitlistEntries,
  getOrganizerAnalytics,
  removeWaitlistEntry,
} from '../services/platformService';
import { sendBookingEmailNotification } from '../services/emailService';
import { asyncHandler } from './asyncHandler';

export function createBookingRouter(pool: Pool, config: AppConfig): Router {
  const router = Router();
  const requireAuth = createRequireAuth(config.jwtSecret);

  router.use(requireAuth);

  router.post(
    '/holds/:holdId/confirm',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const headerKey = req.header('Idempotency-Key');
      const body = req.body ?? {};
      const bodyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey : '';
      const idempotencyKey = (headerKey ?? bodyKey ?? '').trim();
      const promoCode =
        typeof body.promo_code === 'string'
          ? body.promo_code
          : typeof body.promoCode === 'string'
            ? body.promoCode
            : undefined;
      const paymentMethod =
        typeof body.payment_method === 'string'
          ? body.payment_method
          : typeof body.paymentMethod === 'string'
            ? body.paymentMethod
            : undefined;
      const addonIds = Array.isArray(body.addon_ids)
        ? body.addon_ids
        : Array.isArray(body.addonIds)
          ? body.addonIds
          : undefined;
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

      const result = await confirmHold(pool, {
        holdId: String(req.params.holdId),
        userId: req.user!.id,
        idempotencyKey,
        promoCode,
        paymentMethod,
        addonIds,
        boardingPoint,
        droppingPoint,
      });

      if (result.replayed) {
        res.setHeader('X-Idempotent-Replay', 'true');
      } else if (result.status === 200) {
        const booking = result.body.booking as { id?: string } | undefined;
        if (booking?.id) {
          try {
            const emailContext = await getBookingEmailContext(pool, booking.id);
            if (emailContext) {
              await sendBookingEmailNotification(config, emailContext);
            }
          } catch (emailErr) {
            console.error('Post-confirmation email lookup failed:', emailErr);
          }
        }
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
      try {
        const emailContext = await getBookingEmailContext(pool, result.booking.id);
        if (emailContext) {
          await sendBookingEmailNotification(config, emailContext);
        }
      } catch (emailErr) {
        console.error('Post-cancellation email lookup failed:', emailErr);
      }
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

  router.post(
    '/checkin',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const body = req.body ?? {};
      const ticketCode =
        typeof body.ticket_code === 'string'
          ? body.ticket_code
          : typeof body.ticketCode === 'string'
            ? body.ticketCode
            : '';
      const result = await checkInTicket(pool, {
        ticketCode,
        organizerUserId: req.user!.id,
      });
      res.status(200).json(result);
    })
  );

  router.post(
    '/bookings/:bookingId/transfer',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const body = req.body ?? {};
      const recipientEmail =
        typeof body.recipient_email === 'string'
          ? body.recipient_email
          : typeof body.recipientEmail === 'string'
            ? body.recipientEmail
            : '';
      const result = await transferBooking(pool, {
        bookingId: String(req.params.bookingId),
        currentUserId: req.user!.id,
        recipientEmail,
      });
      res.status(200).json(result);
    })
  );

  router.get(
    '/my-waitlist',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const waitlist = await getMyWaitlistEntries(pool, req.user!.id);
      res.status(200).json({ waitlist });
    })
  );

  router.delete(
    '/waitlist/:waitlistId',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const result = await removeWaitlistEntry(pool, {
        waitlistId: String(req.params.waitlistId),
        userId: req.user!.id,
      });
      res.status(200).json(result);
    })
  );

  router.get(
    '/organizer/analytics',
    asyncHandler(async (req: AuthenticatedRequest, res) => {
      const analytics = await getOrganizerAnalytics(pool, req.user!.id);
      res.status(200).json(analytics);
    })
  );

  return router;
}
