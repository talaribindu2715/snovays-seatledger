import { Pool } from 'pg';
import { withTransaction } from '../db/pool.js';
import { AuthUser } from '../types/index.js';
import { writeAuditLog } from '../utils/audit.js';
import { AppError } from '../utils/errors.js';

export async function verifyAndCheckIn(pool: Pool, rawPassCode: string, actor: AuthUser) {
  const passCode = rawPassCode.trim().toUpperCase();
  if (!passCode) {
    throw new AppError(400, 'INVALID_PASS_CODE', 'Pass code is required');
  }

  return withTransaction(pool, async (client) => {
    const res = await client.query<{
      id: string;
      event_id: string;
      user_id: string;
      pass_code: string;
      quantity: number;
      status: string;
      checked_in_at: string | null;
      organizer_id: string;
      event_title: string;
      venue: string;
      event_date: string;
      pass_label: string;
      attendee_name: string;
      attendee_email: string;
    }>(
      `SELECT
         b.id, b.event_id, b.user_id, b.pass_code, b.quantity, b.status, b.checked_in_at,
         e.organizer_id, e.title AS event_title, e.venue, e.event_date, e.pass_label,
         u.full_name AS attendee_name, u.email AS attendee_email
       FROM bookings b
       JOIN events e ON e.id = b.event_id
       JOIN users u ON u.id = b.user_id
       WHERE b.pass_code = $1
       FOR UPDATE OF b`,
      [passCode]
    );

    const record = res.rows[0];
    if (!record) {
      throw new AppError(404, 'PASS_NOT_FOUND', `No pass found for code "${passCode}"`);
    }

    if (actor.role !== 'ADMIN' && record.organizer_id !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'You can only check in passes for your own events');
    }

    if (record.status === 'CHECKED_IN' || record.checked_in_at !== null) {
      throw new AppError(
        409,
        'ALREADY_CHECKED_IN',
        `Pass ${passCode} was already checked in at ${new Date(record.checked_in_at!).toLocaleString()}`
      );
    }

    if (record.status !== 'CONFIRMED') {
      throw new AppError(
        409,
        'PASS_NOT_VALID',
        `Pass ${passCode} is ${record.status} and cannot be checked in`
      );
    }

    const updatedRes = await client.query<{ checked_in_at: string }>(
      `UPDATE bookings
       SET status = 'CHECKED_IN',
           checked_in_at = NOW(),
           checked_in_by = $2,
           updated_at = NOW()
       WHERE id = $1
       RETURNING checked_in_at`,
      [record.id, actor.id]
    );

    await writeAuditLog(client, {
      actorId: actor.id,
      action: 'PASS_CHECKED_IN',
      entityType: 'booking',
      entityId: record.id,
      metadata: { pass_code: passCode, event_id: record.event_id },
    });

    return {
      booking_id: record.id,
      pass_code: record.pass_code,
      quantity: record.quantity,
      status: 'CHECKED_IN',
      checked_in_at: updatedRes.rows[0].checked_in_at,
      event_title: record.event_title,
      venue: record.venue,
      event_date: record.event_date,
      pass_label: record.pass_label,
      attendee_name: record.attendee_name,
      attendee_email: record.attendee_email,
    };
  });
}

export async function listRecentCheckIns(pool: Pool, actor: AuthUser) {
  const isAdmin = actor.role === 'ADMIN';
  const res = await pool.query(
    `SELECT
       b.id, b.pass_code, b.quantity, b.checked_in_at,
       e.title AS event_title, e.venue,
       u.full_name AS attendee_name, u.email AS attendee_email
     FROM bookings b
     JOIN events e ON e.id = b.event_id
     JOIN users u ON u.id = b.user_id
     WHERE b.status = 'CHECKED_IN'
       ${isAdmin ? '' : 'AND e.organizer_id = $1'}
     ORDER BY b.checked_in_at DESC
     LIMIT 25`,
    isAdmin ? [] : [actor.id]
  );
  return res.rows;
}
