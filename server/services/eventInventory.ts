import { PoolClient } from 'pg';
import { AppError } from '../db/errors';

export interface EventRow {
  id: string;
  organizer_id: string;
  name: string;
  description: string;
  venue: string;
  city: string;
  category: string;
  price_inr: number;
  event_date: string;
  capacity: number;
  boarding_points?: string[];
  dropping_points?: string[];
  live_stage?: string | null;
  image_url?: string | null;
  created_at: string;
}

export interface EventInventory {
  capacity: number;
  active_holds: number;
  confirmed_bookings: number;
  available_seats: number;
}

/**
 * Promotes WAITING waitlist entries to NOTIFIED whenever open capacity can fit their request.
 */
export async function notifyWaitlistIfSeatsOpen(
  client: PoolClient,
  eventId: string,
  knownAvailableSeats?: number
): Promise<number> {
  if (knownAvailableSeats !== undefined && knownAvailableSeats <= 0) {
    return 0;
  }
  const res = await client.query(
    `UPDATE event_waitlist w
     SET status = 'NOTIFIED', updated_at = NOW()
     FROM events e
     WHERE w.event_id = e.id
       AND w.event_id = $1
       AND w.status = 'WAITING'
       AND w.seats_requested <= (
         e.capacity
         - COALESCE((SELECT SUM(seats)::int FROM holds WHERE event_id = e.id AND status = 'ACTIVE' AND expires_at > NOW()), 0)
         - COALESCE((SELECT SUM(seats)::int FROM bookings WHERE event_id = e.id AND status = 'CONFIRMED'), 0)
       )`,
    [eventId]
  );
  return res.rowCount ?? 0;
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
  const expiredCount = res.rowCount ?? 0;
  if (expiredCount > 0) {
    await notifyWaitlistIfSeatsOpen(client, eventId);
  }
  return expiredCount;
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
    `SELECT id, organizer_id, name, description, venue, city, category, price_inr,
            event_date, capacity, boarding_points, dropping_points, live_stage, image_url, created_at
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
