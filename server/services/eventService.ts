import { Pool } from 'pg';
import { AppError, assertUuid } from '../db/errors';
import { withTransaction } from '../db/pool';
import {
  computeEventInventory,
  EventInventory,
  EventRow,
  lockEventAndExpireHolds,
} from './eventInventory';
import { resolveEventTravelPoints } from './bookingExtras';
import {
  SeatLayoutMode,
  SeatSlot,
  generateSeatSlots,
  getLayoutDisplayTitle,
  normalizeSeatLabels,
  resolveSeatLayoutMode,
} from './seatMap';

function withResolvedPoints<T extends EventRow>(event: T): T {
  const pts = resolveEventTravelPoints(
    {
      category: event.category,
      name: event.name,
      venue: event.venue,
      description: event.description,
    },
    event.boarding_points,
    event.dropping_points
  );
  return {
    ...event,
    boarding_points: pts.boarding_points,
    dropping_points: pts.dropping_points,
  };
}

export interface EventWithAvailability extends EventRow, EventInventory {
  organizer_name: string;
}

export interface CreateEventInput {
  organizerId: string;
  name: string;
  description: string;
  venue: string;
  city?: string;
  category?: string;
  priceInr?: number;
  eventDate: string;
  capacity: number;
  boardingPoints?: string[];
  droppingPoints?: string[];
  imageUrl?: string;
}

export interface EventSeatStatus extends SeatSlot {
  status: 'AVAILABLE' | 'HELD' | 'BOOKED';
}

export interface EventSeatMapResult {
  event: EventWithAvailability;
  layout_mode: SeatLayoutMode;
  layout_title: string;
  seats: EventSeatStatus[];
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
  const city = (input.city ?? '').trim();
  const category = (input.category ?? '').trim() || 'General';
  const priceInr = input.priceInr === undefined ? 0 : Number(input.priceInr);
  const capacity = Number(input.capacity);

  if (!name) {
    throw new AppError(400, 'INVALID_EVENT_NAME', 'Event name is required');
  }
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new AppError(400, 'INVALID_CAPACITY', 'Capacity must be an integer >= 1');
  }
  if (!Number.isInteger(priceInr) || priceInr < 0) {
    throw new AppError(400, 'INVALID_PRICE', 'Ticket price must be a non-negative integer');
  }

  const parsedDate = new Date(input.eventDate);
  if (Number.isNaN(parsedDate.getTime())) {
    throw new AppError(400, 'INVALID_EVENT_DATE', 'Valid event_date is required');
  }

  let imageUrl: string | null = null;
  if (typeof input.imageUrl === 'string' && input.imageUrl.trim()) {
    const trimmedUrl = input.imageUrl.trim();
    if (!/^(https?:\/\/|\/)/i.test(trimmedUrl)) {
      throw new AppError(400, 'INVALID_IMAGE_URL', 'Cover image URL must start with http://, https://, or /');
    }
    imageUrl = trimmedUrl;
  }

  const travelPoints = resolveEventTravelPoints(
    { category, name, venue, description },
    input.boardingPoints,
    input.droppingPoints
  );

  const res = await pool.query<EventRow & { organizer_name: string }>(
    `WITH inserted AS (
       INSERT INTO events (
         organizer_id, name, description, venue, city, category, price_inr,
         event_date, capacity, boarding_points, dropping_points, image_url
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12)
       RETURNING id, organizer_id, name, description, venue, city, category, price_inr,
                 event_date, capacity, boarding_points, dropping_points, live_stage, image_url, created_at
     )
     SELECT i.*, u.name AS organizer_name
     FROM inserted i
     JOIN users u ON u.id = i.organizer_id`,
    [
      input.organizerId,
      name,
      description,
      venue,
      city,
      category,
      priceInr,
      parsedDate.toISOString(),
      capacity,
      JSON.stringify(travelPoints.boarding_points),
      JSON.stringify(travelPoints.dropping_points),
      imageUrl,
    ]
  );

  const event = withResolvedPoints(res.rows[0]);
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
    const expiredRes = await client.query<{ event_id: string }>(
      `UPDATE holds
       SET status = 'EXPIRED', updated_at = NOW()
       WHERE status = 'ACTIVE' AND expires_at <= NOW()
       RETURNING event_id`
    );
    if (expiredRes.rows.length > 0) {
      const uniqueIds = Array.from(new Set(expiredRes.rows.map((r) => r.event_id)));
      await client.query(
        `UPDATE event_waitlist w
         SET status = 'NOTIFIED', updated_at = NOW()
         FROM events e
         WHERE w.event_id = e.id
           AND w.event_id = ANY($1::uuid[])
           AND w.status = 'WAITING'
           AND w.seats_requested <= (
             e.capacity
             - COALESCE((SELECT SUM(seats)::int FROM holds WHERE event_id = e.id AND status = 'ACTIVE' AND expires_at > NOW()), 0)
             - COALESCE((SELECT SUM(seats)::int FROM bookings WHERE event_id = e.id AND status = 'CONFIRMED'), 0)
           )`,
        [uniqueIds]
      );
    }

    const res = await client.query<EventWithAvailability>(
      `SELECT
         e.id,
         e.organizer_id,
         u.name AS organizer_name,
         e.name,
         e.description,
         e.venue,
         e.city,
         e.category,
         e.price_inr,
         e.event_date,
         e.capacity,
         e.boarding_points,
         e.dropping_points,
         e.live_stage,
         e.image_url,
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

    return res.rows.map(withResolvedPoints);
  });
}

export async function getEventById(
  pool: Pool,
  eventId: string
): Promise<EventWithAvailability> {
  assertUuid(eventId, 'eventId');

  return withTransaction(pool, async (client) => {
    const event = withResolvedPoints(await lockEventAndExpireHolds(client, eventId));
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

/**
 * Computes the interactive seat map for an event inside a locked transaction,
 * reconciling explicitly labelled seats plus any unlabelled quick-hold/legacy counts.
 */
export async function getEventSeatMap(
  pool: Pool,
  eventId: string
): Promise<EventSeatMapResult> {
  assertUuid(eventId, 'eventId');

  return withTransaction(pool, async (client) => {
    const event = await lockEventAndExpireHolds(client, eventId);
    const inv = await computeEventInventory(client, eventId, event.capacity);
    const orgRes = await client.query<{ name: string }>(
      `SELECT name FROM users WHERE id = $1`,
      [event.organizer_id]
    );

    const activeHoldRes = await client.query<{ seats: number; seat_labels: unknown }>(
      `SELECT seats, seat_labels
       FROM holds
       WHERE event_id = $1 AND status = 'ACTIVE' AND expires_at > NOW()
       ORDER BY created_at ASC`,
      [eventId]
    );

    const confirmedBookRes = await client.query<{ seats: number; seat_labels: unknown }>(
      `SELECT seats, seat_labels
       FROM bookings
       WHERE event_id = $1 AND status = 'CONFIRMED'
       ORDER BY created_at ASC`,
      [eventId]
    );

    const layoutMeta = {
      category: event.category,
      name: event.name,
      description: event.description,
      venue: event.venue,
    };
    const layoutMode = resolveSeatLayoutMode(layoutMeta);
    const slots = generateSeatSlots(event.capacity, layoutMeta, event.price_inr);
    const slotStatuses = new Map<string, 'AVAILABLE' | 'HELD' | 'BOOKED'>();
    for (const s of slots) {
      slotStatuses.set(s.label, 'AVAILABLE');
    }

    let unlabelledBooked = 0;
    for (const row of confirmedBookRes.rows) {
      const labels = normalizeSeatLabels(row.seat_labels).filter((l) => slotStatuses.has(l));
      let assigned = 0;
      for (const l of labels) {
        if (slotStatuses.get(l) === 'AVAILABLE') {
          slotStatuses.set(l, 'BOOKED');
          assigned++;
        }
      }
      unlabelledBooked += Math.max(0, row.seats - assigned);
    }

    let unlabelledHeld = 0;
    for (const row of activeHoldRes.rows) {
      const labels = normalizeSeatLabels(row.seat_labels).filter((l) => slotStatuses.has(l));
      let assigned = 0;
      for (const l of labels) {
        if (slotStatuses.get(l) === 'AVAILABLE') {
          slotStatuses.set(l, 'HELD');
          assigned++;
        }
      }
      unlabelledHeld += Math.max(0, row.seats - assigned);
    }

    for (const s of slots) {
      if (unlabelledBooked <= 0) break;
      if (slotStatuses.get(s.label) === 'AVAILABLE') {
        slotStatuses.set(s.label, 'BOOKED');
        unlabelledBooked--;
      }
    }

    for (const s of slots) {
      if (unlabelledHeld <= 0) break;
      if (slotStatuses.get(s.label) === 'AVAILABLE') {
        slotStatuses.set(s.label, 'HELD');
        unlabelledHeld--;
      }
    }

    return {
      event: withResolvedPoints({
        ...event,
        organizer_name: orgRes.rows[0]?.name ?? 'Unknown',
        ...inv,
      }),
      layout_mode: layoutMode,
      layout_title: getLayoutDisplayTitle(layoutMode),
      seats: slots.map((s) => ({
        ...s,
        status: slotStatuses.get(s.label) ?? 'AVAILABLE',
      })),
    };
  });
}

const VALID_LIVE_STAGES = new Set(['STAGE_0', 'STAGE_1', 'STAGE_2', 'STAGE_3']);

export async function updateEventLiveStage(
  pool: Pool,
  input: { eventId: string; organizerUserId: string; stageIndex: number | null }
): Promise<EventWithAvailability> {
  assertUuid(input.eventId, 'eventId');

  let nextStage: string | null = null;
  if (input.stageIndex !== null && input.stageIndex !== undefined) {
    const idx = Number(input.stageIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx > 3) {
      throw new AppError(400, 'INVALID_STAGE', 'stage_index must be 0, 1, 2, 3, or null');
    }
    const candidate = `STAGE_${idx}`;
    if (!VALID_LIVE_STAGES.has(candidate)) {
      throw new AppError(400, 'INVALID_STAGE', 'Invalid live stage value');
    }
    nextStage = candidate;
  }

  return withTransaction(pool, async (client) => {
    const existing = await lockEventAndExpireHolds(client, input.eventId);
    if (existing.organizer_id !== input.organizerUserId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only the organizer of this event can update its live stage'
      );
    }

    const updatedRes = await client.query<EventRow>(
      `UPDATE events
       SET live_stage = $1
       WHERE id = $2
       RETURNING id, organizer_id, name, description, venue, city, category, price_inr,
                 event_date, capacity, boarding_points, dropping_points, live_stage, image_url, created_at`,
      [nextStage, input.eventId]
    );

    const inv = await computeEventInventory(client, input.eventId, existing.capacity);
    const orgRes = await client.query<{ name: string }>(
      `SELECT name FROM users WHERE id = $1`,
      [existing.organizer_id]
    );

    return {
      ...withResolvedPoints(updatedRes.rows[0]),
      organizer_name: orgRes.rows[0]?.name ?? 'Unknown',
      ...inv,
    };
  });
}
