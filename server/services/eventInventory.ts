import { PoolClient } from 'pg';
import { AppError } from '../db/errors';

export interface EventRow {
  id: string;
  organizer_id: string;
  name: string;
  description: string;
  venue: string;
  event_date: string;
  capacity: number;
  created_at: string;
}

export interface EventInventory {
  capacity: number;
  active_holds: number;
  confirmed_bookings: number;
  available_seats: number;
}

/**
 * Lazily transitions any expired ACTIVE holds for an event to EXPIRED.
 */
export async function expireEventHolds(client: PoolClient, eventId: string): Promise<number> {
  const res = await client.query(
    `UPDATE holds
     SET status = 'EXPIRED', updated_at = NOW()
     WHERE event_id = $1
       AND status = 'ACTIVE'
       AND expires_at <= NOW()`,
    [eventId]
  );
  return res.rowCount ?? 0;
}

/**
 * Acquires the canonical FOR UPDATE row lock on an event and expires stale holds.
 * Must always be called before locking or mutating holds/bookings for the event.
 */
export async function lockEventAndExpireHolds(
  client: PoolClient,
  eventId: string
): Promise<EventRow> {
  const eventRes = await client.query<EventRow>(
    `SELECT id, organizer_id, name, description, venue, event_date, capacity, created_at
     FROM events
     WHERE id = $1
     FOR UPDATE`,
    [eventId]
  );

  if (eventRes.rows.length === 0) {
    throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }

  await expireEventHolds(client, eventId);
  return eventRes.rows[0];
}

/**
 * Computes exact live seat counts for an event inside an active transaction.
 */
export async function computeEventInventory(
  client: PoolClient,
  eventId: string,
  capacity: number
): Promise<EventInventory> {
  const res = await client.query<{ active_holds: number; confirmed_bookings: number }>(
    `SELECT
       COALESCE((
         SELECT SUM(seats)::int
         FROM holds
         WHERE event_id = $1 AND status = 'ACTIVE' AND expires_at > NOW()
       ), 0) AS active_holds,
       COALESCE((
         SELECT SUM(seats)::int
         FROM bookings
         WHERE event_id = $1 AND status = 'CONFIRMED'
       ), 0) AS confirmed_bookings`,
    [eventId]
  );

  const { active_holds, confirmed_bookings } = res.rows[0];
  return {
    capacity,
    active_holds,
    confirmed_bookings,
    available_seats: capacity - active_holds - confirmed_bookings,
  };
}
