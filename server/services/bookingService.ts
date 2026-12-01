import { Pool, PoolClient } from 'pg';
import { AppError, assertUuid } from '../db/errors';
import { withTransaction } from '../db/pool';
import {
  computeEventInventory,
  EventInventory,
  expireEventHolds,
  lockEventAndExpireHolds,
} from './eventInventory';

export interface HoldRow {
  id: string;
  event_id: string;
  user_id: string;
  seats: number;
  status: 'ACTIVE' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED';
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface BookingRow {
  id: string;
  event_id: string;
  user_id: string;
  hold_id: string;
  seats: number;
  status: 'CONFIRMED' | 'CANCELLED';
  created_at: string;
  updated_at: string;
}

export interface PlaceHoldResult {
  hold: HoldRow;
  inventory: EventInventory;
}

export interface ConfirmHoldResult {
  status: number;
  body: Record<string, unknown>;
  replayed: boolean;
}

async function lookupIdempotency(
  client: PoolClient,
  userId: string,
  holdId: string,
  idempotencyKey: string
): Promise<ConfirmHoldResult | null> {
  const existing = await client.query<{
    hold_id: string;
    response_status: number;
    response_body: Record<string, unknown>;
  }>(
    `SELECT hold_id, response_status, response_body
     FROM idempotency_keys
     WHERE user_id = $1 AND idempotency_key = $2`,
    [userId, idempotencyKey]
  );

  if (existing.rows.length === 0) {
    return null;
  }

  const row = existing.rows[0];
  if (row.hold_id !== holdId) {
    throw new AppError(
      422,
      'IDEMPOTENCY_KEY_MISMATCH',
      'Idempotency-Key has already been used for a different hold'
    );
  }

  return {
    status: row.response_status,
    body: row.response_body,
    replayed: true,
  };
}

async function saveIdempotency(
  client: PoolClient,
  userId: string,
  holdId: string,
  idempotencyKey: string,
  status: number,
  body: Record<string, unknown>
): Promise<void> {
  const res = await client.query(
    `INSERT INTO idempotency_keys (user_id, hold_id, idempotency_key, response_status, response_body)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     ON CONFLICT (user_id, idempotency_key) DO NOTHING
     RETURNING id`,
    [userId, holdId, idempotencyKey, status, JSON.stringify(body)]
  );

  if (res.rowCount === 0) {
    throw new AppError(
      422,
      'IDEMPOTENCY_KEY_MISMATCH',
      'Idempotency-Key conflict with concurrent request'
    );
  }
}

/**
 * G1 & G2: Places a short-lived hold inside a row-locked transaction on the event.
 */
export async function placeHold(
  pool: Pool,
  input: { eventId: string; userId: string; seats: number; ttlSeconds: number }
): Promise<PlaceHoldResult> {
  assertUuid(input.eventId, 'eventId');
  const seats = Number(input.seats);
  if (!Number.isInteger(seats) || seats < 1) {
    throw new AppError(400, 'INVALID_SEATS', 'Requested seats must be an integer >= 1');
  }

  return withTransaction(pool, async (client) => {
    const event = await lockEventAndExpireHolds(client, input.eventId);
    const currentInv = await computeEventInventory(client, input.eventId, event.capacity);

    if (currentInv.active_holds + currentInv.confirmed_bookings + seats > event.capacity) {
      throw new AppError(
        409,
        'INSUFFICIENT_SEATS',
        `Only ${currentInv.available_seats} seat(s) available; requested ${seats}`
      );
    }

    const holdRes = await client.query<HoldRow>(
      `INSERT INTO holds (event_id, user_id, seats, status, expires_at)
       VALUES ($1, $2, $3, 'ACTIVE', NOW() + ($4 * INTERVAL '1 second'))
       RETURNING id, event_id, user_id, seats, status, expires_at, created_at, updated_at`,
      [input.eventId, input.userId, seats, input.ttlSeconds]
    );

    const inventory = await computeEventInventory(client, input.eventId, event.capacity);
    return {
      hold: holdRes.rows[0],
      inventory,
    };
  });
}

async function lockEventAndHold(
  client: PoolClient,
  holdId: string
): Promise<{
  event: { id: string; capacity: number };
  hold: HoldRow & { is_expired: boolean };
}> {
  const lookupRes = await client.query<{ event_id: string }>(
    `SELECT event_id FROM holds WHERE id = $1`,
    [holdId]
  );
  if (lookupRes.rows.length === 0) {
    throw new AppError(404, 'HOLD_NOT_FOUND', 'Hold not found');
  }

  const eventId = lookupRes.rows[0].event_id;

  // Canonical lock ordering: lock event first, then hold
  const eventRes = await client.query<{ id: string; capacity: number }>(
    `SELECT id, capacity FROM events WHERE id = $1 FOR UPDATE`,
    [eventId]
  );
  const event = eventRes.rows[0];
  if (!event) {
    throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }

  const holdRes = await client.query<HoldRow & { is_expired: boolean }>(
    `SELECT id, event_id, user_id, seats, status, expires_at, created_at, updated_at,
            (expires_at <= NOW()) AS is_expired
     FROM holds
     WHERE id = $1
     FOR UPDATE`,
    [holdId]
  );
  const hold = holdRes.rows[0];
  if (!hold) {
    throw new AppError(404, 'HOLD_NOT_FOUND', 'Hold not found');
  }

  return { event, hold };
}

/**
 * G3 & G4: Idempotently confirms a hold into a booking with strict ownership
 * and canonical lock ordering (events -> holds).
 */
export async function confirmHold(
  pool: Pool,
  input: { holdId: string; userId: string; idempotencyKey: string }
): Promise<ConfirmHoldResult> {
  assertUuid(input.holdId, 'holdId');
  const idempotencyKey = input.idempotencyKey.trim();
  if (!idempotencyKey || idempotencyKey.length > 255) {
    throw new AppError(
      400,
      'MISSING_IDEMPOTENCY_KEY',
      'A non-empty Idempotency-Key (<= 255 chars) is required'
    );
  }

  return withTransaction(pool, async (client) => {
    const fastHit = await lookupIdempotency(client, input.userId, input.holdId, idempotencyKey);
    if (fastHit) {
      return fastHit;
    }

    const { event, hold } = await lockEventAndHold(client, input.holdId);

    // Re-check idempotency after acquiring locks in case a concurrent duplicate just committed
    const lockedHit = await lookupIdempotency(client, input.userId, input.holdId, idempotencyKey);
    if (lockedHit) {
      return lockedHit;
    }

    // G4: Strict server-side ownership enforcement
    if (hold.user_id !== input.userId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to confirm this hold');
    }

    // G2: Lazy expiration check
    if ((hold.status === 'ACTIVE' && hold.is_expired) || hold.status === 'EXPIRED') {
      await expireEventHolds(client, event.id);
      const body = {
        error: 'HOLD_EXPIRED',
        message: 'Hold has expired and seats have been released',
      };
      await saveIdempotency(client, input.userId, input.holdId, idempotencyKey, 410, body);
      return { status: 410, body, replayed: false };
    }

    if (hold.status !== 'ACTIVE') {
      const body = {
        error: 'HOLD_NOT_ACTIVE',
        message: `Hold cannot be confirmed because its status is ${hold.status}`,
      };
      await saveIdempotency(client, input.userId, input.holdId, idempotencyKey, 409, body);
      return { status: 409, body, replayed: false };
    }

    // Clean up any other expired holds on this event before computing inventory
    await expireEventHolds(client, event.id);

    const updatedHoldRes = await client.query<HoldRow>(
      `UPDATE holds
       SET status = 'CONFIRMED', updated_at = NOW()
       WHERE id = $1
       RETURNING id, event_id, user_id, seats, status, expires_at, created_at, updated_at`,
      [input.holdId]
    );

    const bookingRes = await client.query<BookingRow>(
      `INSERT INTO bookings (event_id, user_id, hold_id, seats, status)
       VALUES ($1, $2, $3, $4, 'CONFIRMED')
       RETURNING id, event_id, user_id, hold_id, seats, status, created_at, updated_at`,
      [event.id, input.userId, input.holdId, hold.seats]
    );

    const inventory = await computeEventInventory(client, event.id, event.capacity);
    const body = {
      booking: bookingRes.rows[0],
      hold: updatedHoldRes.rows[0],
      inventory,
    };

    await saveIdempotency(client, input.userId, input.holdId, idempotencyKey, 200, body);
    return { status: 200, body, replayed: false };
  });
}

/**
 * G4 & G5: Cancels an ACTIVE hold owned by the user, immediately freeing seats.
 */
export async function cancelHold(
  pool: Pool,
  input: { holdId: string; userId: string }
): Promise<{ status: number; body: Record<string, unknown> }> {
  assertUuid(input.holdId, 'holdId');

  return withTransaction(pool, async (client) => {
    const { event, hold } = await lockEventAndHold(client, input.holdId);

    if (hold.user_id !== input.userId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to cancel this hold');
    }

    if ((hold.status === 'ACTIVE' && hold.is_expired) || hold.status === 'EXPIRED') {
      await expireEventHolds(client, event.id);
      const inventory = await computeEventInventory(client, event.id, event.capacity);
      return {
        status: 410,
        body: {
          error: 'HOLD_EXPIRED',
          message: 'Hold had already expired and seats were released',
          inventory,
        },
      };
    }

    if (hold.status !== 'ACTIVE') {
      throw new AppError(
        409,
        'HOLD_NOT_ACTIVE',
        `Hold cannot be cancelled because its status is ${hold.status}`
      );
    }

    const updatedRes = await client.query<HoldRow>(
      `UPDATE holds
       SET status = 'CANCELLED', updated_at = NOW()
       WHERE id = $1
       RETURNING id, event_id, user_id, seats, status, expires_at, created_at, updated_at`,
      [input.holdId]
    );

    await expireEventHolds(client, event.id);
    const inventory = await computeEventInventory(client, event.id, event.capacity);

    return {
      status: 200,
      body: {
        hold: updatedRes.rows[0],
        inventory,
      },
    };
  });
}

/**
 * G4 & G5: Cancels a CONFIRMED booking owned by the user, immediately freeing seats.
 */
export async function cancelBooking(
  pool: Pool,
  input: { bookingId: string; userId: string }
): Promise<{ booking: BookingRow; inventory: EventInventory }> {
  assertUuid(input.bookingId, 'bookingId');

  return withTransaction(pool, async (client) => {
    const lookupRes = await client.query<{ event_id: string }>(
      `SELECT event_id FROM bookings WHERE id = $1`,
      [input.bookingId]
    );
    if (lookupRes.rows.length === 0) {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
    }

    const eventId = lookupRes.rows[0].event_id;
    const event = await lockEventAndExpireHolds(client, eventId);

    const bookingRes = await client.query<BookingRow>(
      `SELECT id, event_id, user_id, hold_id, seats, status, created_at, updated_at
       FROM bookings
       WHERE id = $1
       FOR UPDATE`,
      [input.bookingId]
    );
    const booking = bookingRes.rows[0];
    if (!booking) {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
    }

    if (booking.user_id !== input.userId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to cancel this booking');
    }

    if (booking.status !== 'CONFIRMED') {
      throw new AppError(
        409,
        'BOOKING_NOT_CONFIRMED',
        `Booking cannot be cancelled because its status is ${booking.status}`
      );
    }

    const updatedRes = await client.query<BookingRow>(
      `UPDATE bookings
       SET status = 'CANCELLED', updated_at = NOW()
       WHERE id = $1
       RETURNING id, event_id, user_id, hold_id, seats, status, created_at, updated_at`,
      [input.bookingId]
    );

    const inventory = await computeEventInventory(client, event.id, event.capacity);
    return {
      booking: updatedRes.rows[0],
      inventory,
    };
  });
}

export async function getMyBookingsAndHolds(pool: Pool, userId: string) {
  return withTransaction(pool, async (client) => {
    await client.query(
      `UPDATE holds
       SET status = 'EXPIRED', updated_at = NOW()
       WHERE user_id = $1 AND status = 'ACTIVE' AND expires_at <= NOW()`,
      [userId]
    );

    const holdsRes = await client.query(
      `SELECT
         h.id, h.event_id, h.user_id, h.seats, h.status, h.expires_at, h.created_at, h.updated_at,
         e.name AS event_name, e.venue AS event_venue, e.event_date
       FROM holds h
       JOIN events e ON e.id = h.event_id
       WHERE h.user_id = $1
       ORDER BY h.created_at DESC`,
      [userId]
    );

    const bookingsRes = await client.query(
      `SELECT
         b.id, b.event_id, b.user_id, b.hold_id, b.seats, b.status, b.created_at, b.updated_at,
         e.name AS event_name, e.venue AS event_venue, e.event_date
       FROM bookings b
       JOIN events e ON e.id = b.event_id
       WHERE b.user_id = $1
       ORDER BY b.created_at DESC`,
      [userId]
    );

    return {
      holds: holdsRes.rows,
      bookings: bookingsRes.rows,
    };
  });
}

/**
 * G2: Background sweeper that marks expired ACTIVE holds as EXPIRED.
 */
export async function sweepExpiredHolds(pool: Pool): Promise<number> {
  const res = await pool.query(
    `UPDATE holds
     SET status = 'EXPIRED', updated_at = NOW()
     WHERE status = 'ACTIVE' AND expires_at <= NOW()`
  );
  return res.rowCount ?? 0;
}
