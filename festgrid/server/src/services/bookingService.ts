import crypto from 'crypto';
import { Pool } from 'pg';
import { withTransaction } from '../db/pool.js';
import { AuthUser, BookingRecord, EventRecord } from '../types/index.js';
import { writeAuditLog } from '../utils/audit.js';
import { AppError, assertUuid } from '../utils/errors.js';

function generatePassCode(): string {
  return `FG-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
}

/**
 * Row-locked booking inside a single transaction:
 * - Locks event row FOR UPDATE
 * - Validates PUBLISHED status, available_capacity >= quantity, and max_per_user
 * - Decrements available_capacity and issues a unique pass_code
 */
export async function createBooking(
  pool: Pool,
  userId: string,
  eventId: string,
  quantity: number
): Promise<{ booking: BookingRecord; event: EventRecord }> {
  assertUuid(eventId, 'eventId');
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new AppError(400, 'INVALID_QUANTITY', 'Quantity must be an integer >= 1');
  }

  return withTransaction(pool, async (client) => {
    const eventRes = await client.query<EventRecord>(
      `SELECT * FROM events WHERE id = $1 FOR UPDATE`,
      [eventId]
    );
    const event = eventRes.rows[0];
    if (!event) {
      throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found');
    }

    if (event.status !== 'PUBLISHED') {
      throw new AppError(409, 'EVENT_NOT_PUBLISHED', 'Passes can only be booked for published events');
    }

    if (event.available_capacity < quantity) {
      throw new AppError(
        409,
        'INSUFFICIENT_CAPACITY',
        `Only ${event.available_capacity} pass(es) remaining; requested ${quantity}`
      );
    }

    const heldRes = await client.query<{ held: number }>(
      `SELECT COALESCE(SUM(quantity), 0)::int AS held
       FROM bookings
       WHERE event_id = $1
         AND user_id = $2
         AND status IN ('CONFIRMED', 'CHECKED_IN')`,
      [eventId, userId]
    );
    const alreadyHeld = heldRes.rows[0].held;

    if (alreadyHeld + quantity > event.max_per_user) {
      throw new AppError(
        409,
        'USER_LIMIT_EXCEEDED',
        `Per-user limit is ${event.max_per_user}; you already hold ${alreadyHeld} pass(es)`
      );
    }

    const updatedEventRes = await client.query<EventRecord>(
      `UPDATE events
       SET available_capacity = available_capacity - $2, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [eventId, quantity]
    );

    const passCode = generatePassCode();
    const bookingRes = await client.query<BookingRecord>(
      `INSERT INTO bookings (event_id, user_id, pass_code, quantity, status)
       VALUES ($1, $2, $3, $4, 'CONFIRMED')
       RETURNING *`,
      [eventId, userId, passCode, quantity]
    );

    const booking = bookingRes.rows[0];
    await writeAuditLog(client, {
      actorId: userId,
      action: 'BOOKING_CREATED',
      entityType: 'booking',
      entityId: booking.id,
      metadata: { event_id: eventId, quantity, pass_code: passCode },
    });

    return {
      booking,
      event: updatedEventRes.rows[0],
    };
  });
}

/**
 * Cancels a CONFIRMED booking using canonical lock ordering (events -> bookings)
 * and restores available_capacity.
 */
export async function cancelBooking(
  pool: Pool,
  bookingId: string,
  actor: AuthUser
): Promise<{ booking: BookingRecord; event: EventRecord }> {
  assertUuid(bookingId, 'bookingId');

  return withTransaction(pool, async (client) => {
    const lookupRes = await client.query<{ event_id: string }>(
      `SELECT event_id FROM bookings WHERE id = $1`,
      [bookingId]
    );
    if (lookupRes.rows.length === 0) {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
    }

    const eventId = lookupRes.rows[0].event_id;
    const eventRes = await client.query<EventRecord>(
      `SELECT * FROM events WHERE id = $1 FOR UPDATE`,
      [eventId]
    );
    const event = eventRes.rows[0];
    if (!event) {
      throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found');
    }

    const bookingRes = await client.query<BookingRecord>(
      `SELECT * FROM bookings WHERE id = $1 FOR UPDATE`,
      [bookingId]
    );
    const booking = bookingRes.rows[0];
    if (!booking) {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
    }

    if (actor.role !== 'ADMIN' && booking.user_id !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'You can only cancel your own passes');
    }

    if (booking.status !== 'CONFIRMED') {
      throw new AppError(
        409,
        'BOOKING_NOT_CANCELLABLE',
        `Booking cannot be cancelled because its status is ${booking.status}`
      );
    }

    const updatedBookingRes = await client.query<BookingRecord>(
      `UPDATE bookings
       SET status = 'CANCELLED', updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [bookingId]
    );

    const updatedEventRes = await client.query<EventRecord>(
      `UPDATE events
       SET available_capacity = available_capacity + $2, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [eventId, booking.quantity]
    );

    await client.query(
      `UPDATE pass_transfers
       SET status = 'REJECTED', reviewed_by = $2, updated_at = NOW()
       WHERE booking_id = $1 AND status = 'PENDING'`,
      [bookingId, actor.id]
    );

    await writeAuditLog(client, {
      actorId: actor.id,
      action: 'BOOKING_CANCELLED',
      entityType: 'booking',
      entityId: bookingId,
      metadata: { event_id: eventId, restored_quantity: booking.quantity },
    });

    return {
      booking: updatedBookingRes.rows[0],
      event: updatedEventRes.rows[0],
    };
  });
}

export async function getMyBookings(pool: Pool, userId: string) {
  const res = await pool.query(
    `SELECT
       b.*,
       e.title AS event_title,
       e.category AS event_category,
       e.venue AS event_venue,
       e.event_date,
       e.pass_label,
       e.status AS event_status,
       pt.id AS pending_transfer_id,
       pt.to_user_email AS pending_transfer_email
     FROM bookings b
     JOIN events e ON e.id = b.event_id
     LEFT JOIN pass_transfers pt ON pt.booking_id = b.id AND pt.status = 'PENDING'
     WHERE b.user_id = $1
     ORDER BY b.created_at DESC`,
    [userId]
  );
  return res.rows;
}

export async function getEventBookings(pool: Pool, eventId: string, actor: AuthUser) {
  assertUuid(eventId, 'eventId');
  const evRes = await pool.query<{ id: string; organizer_id: string }>(
    `SELECT id, organizer_id FROM events WHERE id = $1`,
    [eventId]
  );
  const ev = evRes.rows[0];
  if (!ev) {
    throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }
  if (actor.role !== 'ADMIN' && ev.organizer_id !== actor.id) {
    throw new AppError(403, 'FORBIDDEN', 'Only the event organizer or an admin can inspect event passes');
  }

  const res = await pool.query(
    `SELECT
       b.*,
       u.full_name AS attendee_name,
       u.email AS attendee_email
     FROM bookings b
     JOIN users u ON u.id = b.user_id
     WHERE b.event_id = $1
     ORDER BY b.created_at DESC`,
    [eventId]
  );
  return res.rows;
}
