import crypto from 'crypto';
import { Pool } from 'pg';
import { withTransaction } from '../db/pool.js';
import { AuthUser, BookingRecord, EventRecord } from '../types/index.js';
import { writeAuditLog } from '../utils/audit.js';
import { AppError, assertUuid, isPgErrorCode } from '../utils/errors.js';

export async function requestTransfer(
  pool: Pool,
  fromUserId: string,
  bookingId: string,
  toUserEmail: string
) {
  assertUuid(bookingId, 'bookingId');
  const normalizedEmail = toUserEmail.trim().toLowerCase();

  return withTransaction(pool, async (client) => {
    const recipientRes = await client.query<{ id: string; email: string; is_active: boolean }>(
      `SELECT id, email, is_active FROM users WHERE email = $1`,
      [normalizedEmail]
    );
    const recipient = recipientRes.rows[0];
    if (!recipient || !recipient.is_active) {
      throw new AppError(404, 'RECIPIENT_NOT_FOUND', 'No active FestGrid user found with that email');
    }
    if (recipient.id === fromUserId) {
      throw new AppError(400, 'SELF_TRANSFER', 'You cannot transfer a pass to yourself');
    }

    const lookupRes = await client.query<{ event_id: string }>(
      `SELECT event_id FROM bookings WHERE id = $1`,
      [bookingId]
    );
    if (lookupRes.rows.length === 0) {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
    }

    const eventId = lookupRes.rows[0].event_id;
    await client.query(`SELECT id FROM events WHERE id = $1 FOR UPDATE`, [eventId]);

    const bookingRes = await client.query<BookingRecord>(
      `SELECT * FROM bookings WHERE id = $1 FOR UPDATE`,
      [bookingId]
    );
    const booking = bookingRes.rows[0];

    if (booking.user_id !== fromUserId) {
      throw new AppError(403, 'FORBIDDEN', 'You can only transfer your own passes');
    }

    if (booking.status !== 'CONFIRMED' || booking.checked_in_at !== null) {
      throw new AppError(
        409,
        'PASS_NOT_TRANSFERABLE',
        `Pass cannot be transferred when status is ${booking.status}`
      );
    }

    try {
      const insertRes = await client.query(
        `INSERT INTO pass_transfers (booking_id, from_user_id, to_user_email, to_user_id, status)
         VALUES ($1, $2, $3, $4, 'PENDING')
         RETURNING *`,
        [bookingId, fromUserId, normalizedEmail, recipient.id]
      );
      const transfer = insertRes.rows[0];
      await writeAuditLog(client, {
        actorId: fromUserId,
        action: 'TRANSFER_REQUESTED',
        entityType: 'pass_transfer',
        entityId: transfer.id,
        metadata: { booking_id: bookingId, to_user_email: normalizedEmail },
      });
      return transfer;
    } catch (err) {
      if (isPgErrorCode(err, '23505')) {
        throw new AppError(409, 'TRANSFER_ALREADY_PENDING', 'A transfer request is already pending for this pass');
      }
      throw err;
    }
  });
}

export async function reviewTransfer(
  pool: Pool,
  transferId: string,
  actor: AuthUser,
  decision: 'APPROVED' | 'REJECTED'
) {
  assertUuid(transferId, 'transferId');

  return withTransaction(pool, async (client) => {
    const metaRes = await client.query<{ booking_id: string; event_id: string }>(
      `SELECT pt.booking_id, b.event_id
       FROM pass_transfers pt
       JOIN bookings b ON b.id = pt.booking_id
       WHERE pt.id = $1`,
      [transferId]
    );
    if (metaRes.rows.length === 0) {
      throw new AppError(404, 'TRANSFER_NOT_FOUND', 'Transfer request not found');
    }

    const { booking_id: bookingId, event_id: eventId } = metaRes.rows[0];

    // Canonical lock ordering: events -> bookings -> pass_transfers
    const eventRes = await client.query<EventRecord>(
      `SELECT * FROM events WHERE id = $1 FOR UPDATE`,
      [eventId]
    );
    const event = eventRes.rows[0];
    if (!event) {
      throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found');
    }

    if (actor.role !== 'ADMIN' && event.organizer_id !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Only the event organizer or an admin can review this transfer');
    }

    const bookingRes = await client.query<BookingRecord>(
      `SELECT * FROM bookings WHERE id = $1 FOR UPDATE`,
      [bookingId]
    );
    const booking = bookingRes.rows[0];

    const transferRes = await client.query<{
      id: string;
      booking_id: string;
      from_user_id: string;
      to_user_email: string;
      to_user_id: string | null;
      status: string;
    }>(
      `SELECT * FROM pass_transfers WHERE id = $1 FOR UPDATE`,
      [transferId]
    );
    const transfer = transferRes.rows[0];

    if (transfer.status !== 'PENDING') {
      throw new AppError(409, 'TRANSFER_ALREADY_REVIEWED', `Transfer is already ${transfer.status}`);
    }

    if (decision === 'REJECTED') {
      const rejectedRes = await client.query(
        `UPDATE pass_transfers
         SET status = 'REJECTED', reviewed_by = $2, updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [transferId, actor.id]
      );
      await writeAuditLog(client, {
        actorId: actor.id,
        action: 'TRANSFER_REJECTED',
        entityType: 'pass_transfer',
        entityId: transferId,
        metadata: { booking_id: bookingId },
      });
      return { transfer: rejectedRes.rows[0], newBooking: null };
    }

    if (booking.status !== 'CONFIRMED' || booking.checked_in_at !== null) {
      throw new AppError(409, 'PASS_NOT_TRANSFERABLE', 'Original booking is no longer eligible for transfer');
    }

    if (!transfer.to_user_id) {
      throw new AppError(400, 'RECIPIENT_MISSING', 'Recipient account is missing');
    }

    const recipientHeldRes = await client.query<{ held: number }>(
      `SELECT COALESCE(SUM(quantity), 0)::int AS held
       FROM bookings
       WHERE event_id = $1 AND user_id = $2 AND status IN ('CONFIRMED', 'CHECKED_IN')`,
      [eventId, transfer.to_user_id]
    );
    const recipientHeld = recipientHeldRes.rows[0].held;

    if (recipientHeld + booking.quantity > event.max_per_user) {
      throw new AppError(
        409,
        'RECIPIENT_LIMIT_EXCEEDED',
        `Recipient already holds ${recipientHeld} pass(es); limit is ${event.max_per_user}`
      );
    }

    await client.query(
      `UPDATE bookings SET status = 'TRANSFERRED', updated_at = NOW() WHERE id = $1`,
      [bookingId]
    );

    const newPassCode = `FG-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    const newBookingRes = await client.query<BookingRecord>(
      `INSERT INTO bookings (event_id, user_id, pass_code, quantity, status)
       VALUES ($1, $2, $3, $4, 'CONFIRMED')
       RETURNING *`,
      [eventId, transfer.to_user_id, newPassCode, booking.quantity]
    );

    const approvedRes = await client.query(
      `UPDATE pass_transfers
       SET status = 'APPROVED', reviewed_by = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [transferId, actor.id]
    );

    await writeAuditLog(client, {
      actorId: actor.id,
      action: 'TRANSFER_APPROVED',
      entityType: 'pass_transfer',
      entityId: transferId,
      metadata: {
        old_booking_id: bookingId,
        new_booking_id: newBookingRes.rows[0].id,
        to_user_id: transfer.to_user_id,
      },
    });

    return { transfer: approvedRes.rows[0], newBooking: newBookingRes.rows[0] };
  });
}

export async function listMyTransfers(pool: Pool, userId: string) {
  const res = await pool.query(
    `SELECT
       pt.*,
       b.pass_code,
       b.quantity,
       e.title AS event_title,
       e.event_date,
       fu.full_name AS from_user_name,
       fu.email AS from_user_email,
       tu.full_name AS to_user_name
     FROM pass_transfers pt
     JOIN bookings b ON b.id = pt.booking_id
     JOIN events e ON e.id = b.event_id
     JOIN users fu ON fu.id = pt.from_user_id
     LEFT JOIN users tu ON tu.id = pt.to_user_id
     WHERE pt.from_user_id = $1 OR pt.to_user_id = $1
     ORDER BY pt.created_at DESC`,
    [userId]
  );
  return res.rows;
}

export async function listOrganizerTransfers(pool: Pool, actor: AuthUser) {
  const isAdmin = actor.role === 'ADMIN';
  const res = await pool.query(
    `SELECT
       pt.*,
       b.pass_code,
       b.quantity,
       e.id AS event_id,
       e.title AS event_title,
       e.event_date,
       fu.full_name AS from_user_name,
       fu.email AS from_user_email,
       tu.full_name AS to_user_name
     FROM pass_transfers pt
     JOIN bookings b ON b.id = pt.booking_id
     JOIN events e ON e.id = b.event_id
     JOIN users fu ON fu.id = pt.from_user_id
     LEFT JOIN users tu ON tu.id = pt.to_user_id
     ${isAdmin ? '' : 'WHERE e.organizer_id = $1'}
     ORDER BY CASE WHEN pt.status = 'PENDING' THEN 0 ELSE 1 END, pt.created_at DESC`,
    isAdmin ? [] : [actor.id]
  );
  return res.rows;
}
