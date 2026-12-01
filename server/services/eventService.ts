import { Pool } from 'pg';
import { AppError, assertUuid } from '../db/errors';
import { withTransaction } from '../db/pool';
import {
  computeEventInventory,
  EventInventory,
  EventRow,
  lockEventAndExpireHolds,
} from './eventInventory';

export interface EventWithAvailability extends EventRow, EventInventory {
  organizer_name: string;
}

export interface CreateEventInput {
  organizerId: string;
  name: string;
  description: string;
  venue: string;
  eventDate: string;
  capacity: number;
}

export interface ReconciliationReport extends EventInventory {
  event_id: string;
  event_name: string;
  expired_holds: number;
  cancelled_holds: number;
  cancelled_bookings: number;
  reconciled: boolean;
  checked_at: string;
}

export async function createEvent(
  pool: Pool,
  input: CreateEventInput
): Promise<EventWithAvailability> {
  const name = input.name.trim();
  const description = input.description.trim();
  const venue = input.venue.trim();
  const capacity = Number(input.capacity);

  if (!name) {
    throw new AppError(400, 'INVALID_EVENT_NAME', 'Event name is required');
  }
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new AppError(400, 'INVALID_CAPACITY', 'Capacity must be an integer >= 1');
  }

  const parsedDate = new Date(input.eventDate);
  if (Number.isNaN(parsedDate.getTime())) {
    throw new AppError(400, 'INVALID_EVENT_DATE', 'Valid event_date is required');
  }

  const res = await pool.query<EventRow & { organizer_name: string }>(
    `WITH inserted AS (
       INSERT INTO events (organizer_id, name, description, venue, event_date, capacity)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, organizer_id, name, description, venue, event_date, capacity, created_at
     )
     SELECT i.*, u.name AS organizer_name
     FROM inserted i
     JOIN users u ON u.id = i.organizer_id`,
    [input.organizerId, name, description, venue, parsedDate.toISOString(), capacity]
  );

  const event = res.rows[0];
  return {
    ...event,
    active_holds: 0,
    confirmed_bookings: 0,
    available_seats: event.capacity,
  };
}

export async function listEvents(pool: Pool): Promise<EventWithAvailability[]> {
  return withTransaction(pool, async (client) => {
    // Lazy expiry across active holds so read inventory is always exact
    await client.query(
      `UPDATE holds
       SET status = 'EXPIRED', updated_at = NOW()
       WHERE status = 'ACTIVE' AND expires_at <= NOW()`
    );

    const res = await client.query<EventWithAvailability>(
      `SELECT
         e.id,
         e.organizer_id,
         u.name AS organizer_name,
         e.name,
         e.description,
         e.venue,
         e.event_date,
         e.capacity,
         e.created_at,
         COALESCE(h.active_holds, 0)::int AS active_holds,
         COALESCE(b.confirmed_bookings, 0)::int AS confirmed_bookings,
         (e.capacity - COALESCE(h.active_holds, 0) - COALESCE(b.confirmed_bookings, 0))::int AS available_seats
       FROM events e
       JOIN users u ON u.id = e.organizer_id
       LEFT JOIN (
         SELECT event_id, SUM(seats) AS active_holds
         FROM holds
         WHERE status = 'ACTIVE' AND expires_at > NOW()
         GROUP BY event_id
       ) h ON h.event_id = e.id
       LEFT JOIN (
         SELECT event_id, SUM(seats) AS confirmed_bookings
         FROM bookings
         WHERE status = 'CONFIRMED'
         GROUP BY event_id
       ) b ON b.event_id = e.id
       ORDER BY e.event_date ASC, e.created_at DESC`
    );

    return res.rows;
  });
}

export async function getEventById(
  pool: Pool,
  eventId: string
): Promise<EventWithAvailability> {
  assertUuid(eventId, 'eventId');

  return withTransaction(pool, async (client) => {
    const event = await lockEventAndExpireHolds(client, eventId);
    const inv = await computeEventInventory(client, eventId, event.capacity);
    const orgRes = await client.query<{ name: string }>(
      `SELECT name FROM users WHERE id = $1`,
      [event.organizer_id]
    );
    return {
      ...event,
      organizer_name: orgRes.rows[0]?.name ?? 'Unknown',
      ...inv,
    };
  });
}

export async function reconcileEvent(
  pool: Pool,
  eventId: string
): Promise<ReconciliationReport> {
  assertUuid(eventId, 'eventId');

  return withTransaction(pool, async (client) => {
    const event = await lockEventAndExpireHolds(client, eventId);
    const inv = await computeEventInventory(client, eventId, event.capacity);

    const breakdownRes = await client.query<{
      expired_holds: number;
      cancelled_holds: number;
      cancelled_bookings: number;
    }>(
      `SELECT
         COALESCE((SELECT SUM(seats)::int FROM holds WHERE event_id = $1 AND status = 'EXPIRED'), 0) AS expired_holds,
         COALESCE((SELECT SUM(seats)::int FROM holds WHERE event_id = $1 AND status = 'CANCELLED'), 0) AS cancelled_holds,
         COALESCE((SELECT SUM(seats)::int FROM bookings WHERE event_id = $1 AND status = 'CANCELLED'), 0) AS cancelled_bookings`,
      [eventId]
    );

    const { expired_holds, cancelled_holds, cancelled_bookings } = breakdownRes.rows[0];
    const reconciled =
      inv.available_seats >= 0 &&
      inv.available_seats === inv.capacity - inv.active_holds - inv.confirmed_bookings;

    return {
      event_id: event.id,
      event_name: event.name,
      ...inv,
      expired_holds,
      cancelled_holds,
      cancelled_bookings,
      reconciled,
      checked_at: new Date().toISOString(),
    };
  });
}
