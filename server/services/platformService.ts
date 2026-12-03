import { Pool } from 'pg';
import { AppError, assertUuid } from '../db/errors';
import { withTransaction } from '../db/pool';
import { placeHold } from './bookingService';
import { normalizeStoredAddons } from './bookingExtras';
import { computeEventInventory, lockEventAndExpireHolds } from './eventInventory';
import { getEventById, reconcileEvent } from './eventService';
import { normalizeSeatLabels, resolveSeatPricingAndLabels } from './seatMap';

export interface WaitlistEntryItem {
  id: string;
  event_id: string;
  user_id: string;
  seats_requested: number;
  status: 'WAITING' | 'NOTIFIED' | 'FULFILLED';
  created_at: string;
  updated_at: string;
  event_name: string;
  event_venue: string;
  event_city: string;
  event_date: string;
  available_seats: number;
}

export async function joinEventWaitlist(
  pool: Pool,
  input: { eventId: string; userId: string; seatsRequested?: number }
): Promise<{ entry: WaitlistEntryItem; already_waiting: boolean }> {
  assertUuid(input.eventId, 'eventId');
  const seatsRequested = Math.max(1, Number.parseInt(String(input.seatsRequested ?? 1), 10) || 1);

  return withTransaction(pool, async (client) => {
    const event = await lockEventAndExpireHolds(client, input.eventId);
    const inv = await computeEventInventory(client, input.eventId, event.capacity);

    if (inv.available_seats >= seatsRequested) {
      throw new AppError(
        409,
        'SEATS_CURRENTLY_AVAILABLE',
        `${inv.available_seats} seat(s) are available right now — no waitlist needed!`
      );
    }

    const existingRes = await client.query<{ id: string }>(
      `SELECT id FROM event_waitlist
       WHERE event_id = $1 AND user_id = $2 AND status = 'WAITING'`,
      [input.eventId, input.userId]
    );

    let waitlistId: string;
    let alreadyWaiting = false;

    if (existingRes.rows.length > 0) {
      alreadyWaiting = true;
      waitlistId = existingRes.rows[0].id;
      await client.query(
        `UPDATE event_waitlist
         SET seats_requested = $1, updated_at = NOW()
         WHERE id = $2`,
        [seatsRequested, waitlistId]
      );
    } else {
      const insertRes = await client.query<{ id: string }>(
        `INSERT INTO event_waitlist (event_id, user_id, seats_requested, status)
         VALUES ($1, $2, $3, 'WAITING')
         RETURNING id`,
        [input.eventId, input.userId, seatsRequested]
      );
      waitlistId = insertRes.rows[0].id;
    }

    const fullRes = await client.query<WaitlistEntryItem>(
      `SELECT w.id, w.event_id, w.user_id, w.seats_requested, w.status, w.created_at, w.updated_at,
              e.name AS event_name, e.venue AS event_venue, e.city AS event_city, e.event_date,
              $2::int AS available_seats
       FROM event_waitlist w
       JOIN events e ON e.id = w.event_id
       WHERE w.id = $1`,
      [waitlistId, inv.available_seats]
    );

    return {
      entry: fullRes.rows[0],
      already_waiting: alreadyWaiting,
    };
  });
}

export async function getMyWaitlistEntries(
  pool: Pool,
  userId: string
): Promise<WaitlistEntryItem[]> {
  return withTransaction(pool, async (client) => {
    // Ensure expired holds are reclaimed & notified before reading waitlist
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

    const res = await client.query<WaitlistEntryItem>(
      `SELECT w.id, w.event_id, w.user_id, w.seats_requested, w.status, w.created_at, w.updated_at,
              e.name AS event_name, e.venue AS event_venue, e.city AS event_city, e.event_date,
              (
                e.capacity
                - COALESCE((SELECT SUM(seats)::int FROM holds WHERE event_id = e.id AND status = 'ACTIVE' AND expires_at > NOW()), 0)
                - COALESCE((SELECT SUM(seats)::int FROM bookings WHERE event_id = e.id AND status = 'CONFIRMED'), 0)
              )::int AS available_seats
       FROM event_waitlist w
       JOIN events e ON e.id = w.event_id
       WHERE w.user_id = $1 AND w.status IN ('WAITING', 'NOTIFIED')
       ORDER BY w.updated_at DESC`,
      [userId]
    );

    return res.rows;
  });
}

export async function removeWaitlistEntry(
  pool: Pool,
  input: { waitlistId: string; userId: string }
): Promise<{ ok: boolean }> {
  assertUuid(input.waitlistId, 'waitlistId');
  const res = await pool.query(
    `DELETE FROM event_waitlist WHERE id = $1 AND user_id = $2`,
    [input.waitlistId, input.userId]
  );
  if ((res.rowCount ?? 0) === 0) {
    throw new AppError(404, 'WAITLIST_NOT_FOUND', 'Waitlist entry not found');
  }
  return { ok: true };
}

export interface OrganizerEventAnalytics {
  event_id: string;
  name: string;
  category: string;
  venue: string;
  city: string;
  event_date: string;
  price_inr: number;
  capacity: number;
  confirmed_bookings: number;
  active_holds: number;
  available_seats: number;
  occupancy_pct: number;
  ticket_revenue_inr: number;
  addons_revenue_inr: number;
  total_revenue_inr: number;
  waitlist_waiting: number;
  waitlist_notified: number;
  checked_in_count: number;
}

export interface OrganizerAnalyticsSummary {
  total_events: number;
  total_capacity: number;
  total_confirmed_seats: number;
  overall_occupancy_pct: number;
  total_revenue_inr: number;
  total_addons_revenue_inr: number;
  active_waitlist_count: number;
  checked_in_passes: number;
  events: OrganizerEventAnalytics[];
}

export async function getOrganizerAnalytics(
  pool: Pool,
  organizerId: string
): Promise<OrganizerAnalyticsSummary> {
  const res = await pool.query<OrganizerEventAnalytics>(
    `SELECT
       e.id AS event_id,
       e.name,
       COALESCE(e.category, 'General') AS category,
       e.venue,
       e.city,
       e.event_date,
       COALESCE(e.price_inr, 0)::int AS price_inr,
       e.capacity::int AS capacity,
       COALESCE(b.confirmed_seats, 0)::int AS confirmed_bookings,
       COALESCE(h.active_holds, 0)::int AS active_holds,
       (e.capacity - COALESCE(h.active_holds, 0) - COALESCE(b.confirmed_seats, 0))::int AS available_seats,
       ROUND(
         (COALESCE(b.confirmed_seats, 0)::numeric / GREATEST(1, e.capacity)) * 100
       )::int AS occupancy_pct,
       GREATEST(0, COALESCE(b.total_paid_inr, 0) - COALESCE(b.addons_inr, 0))::int AS ticket_revenue_inr,
       COALESCE(b.addons_inr, 0)::int AS addons_revenue_inr,
       COALESCE(b.total_paid_inr, 0)::int AS total_revenue_inr,
       COALESCE(w.waiting_count, 0)::int AS waitlist_waiting,
       COALESCE(w.notified_count, 0)::int AS waitlist_notified,
       COALESCE(b.checked_in_count, 0)::int AS checked_in_count
     FROM events e
     LEFT JOIN (
       SELECT event_id,
              SUM(seats) AS confirmed_seats,
              SUM(total_paid_inr) AS total_paid_inr,
              SUM(addons_inr) AS addons_inr,
              COUNT(*) FILTER (WHERE checked_in_at IS NOT NULL) AS checked_in_count
       FROM bookings
       WHERE status = 'CONFIRMED'
       GROUP BY event_id
     ) b ON b.event_id = e.id
     LEFT JOIN (
       SELECT event_id, SUM(seats) AS active_holds
       FROM holds
       WHERE status = 'ACTIVE' AND expires_at > NOW()
       GROUP BY event_id
     ) h ON h.event_id = e.id
     LEFT JOIN (
       SELECT event_id,
              COUNT(*) FILTER (WHERE status = 'WAITING') AS waiting_count,
              COUNT(*) FILTER (WHERE status = 'NOTIFIED') AS notified_count
       FROM event_waitlist
       GROUP BY event_id
     ) w ON w.event_id = e.id
     WHERE e.organizer_id = $1
     ORDER BY e.event_date ASC, e.created_at DESC`,
    [organizerId]
  );

  const events = res.rows;
  const totalCapacity = events.reduce((s, e) => s + e.capacity, 0);
  const totalConfirmed = events.reduce((s, e) => s + e.confirmed_bookings, 0);
  const totalRevenue = events.reduce((s, e) => s + e.total_revenue_inr, 0);
  const totalAddons = events.reduce((s, e) => s + e.addons_revenue_inr, 0);
  const activeWaitlist = events.reduce((s, e) => s + e.waitlist_waiting + e.waitlist_notified, 0);
  const checkedInPasses = events.reduce((s, e) => s + e.checked_in_count, 0);

  return {
    total_events: events.length,
    total_capacity: totalCapacity,
    total_confirmed_seats: totalConfirmed,
    overall_occupancy_pct:
      totalCapacity > 0 ? Math.round((totalConfirmed / totalCapacity) * 100) : 0,
    total_revenue_inr: totalRevenue,
    total_addons_revenue_inr: totalAddons,
    active_waitlist_count: activeWaitlist,
    checked_in_passes: checkedInPasses,
    events,
  };
}

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function exportEventAttendeesCsv(
  pool: Pool,
  input: { eventId: string; organizerUserId: string }
): Promise<{ filename: string; csv: string }> {
  assertUuid(input.eventId, 'eventId');

  const evRes = await pool.query<{
    id: string;
    organizer_id: string;
    name: string;
    capacity: number;
    category: string;
    venue: string;
    description: string;
    price_inr: number;
  }>(
    `SELECT id, organizer_id, name, capacity, COALESCE(category, 'General') AS category,
            venue, description, COALESCE(price_inr, 0) AS price_inr
     FROM events WHERE id = $1`,
    [input.eventId]
  );
  const event = evRes.rows[0];
  if (!event) {
    throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }
  if (event.organizer_id !== input.organizerUserId) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only the organizer of this event can download its attendee CSV'
    );
  }

  const rowsRes = await pool.query<{
    booking_id: string;
    ticket_code: string | null;
    attendee_name: string;
    attendee_email: string;
    seats: number;
    seat_labels: unknown;
    boarding_point: string | null;
    dropping_point: string | null;
    addons_json: unknown;
    addons_inr: number;
    total_paid_inr: number;
    payment_method: string;
    promo_code: string | null;
    transferred_from_email: string | null;
    checked_in_at: string | null;
    created_at: string;
  }>(
    `SELECT
       b.id AS booking_id,
       b.ticket_code,
       u.name AS attendee_name,
       u.email AS attendee_email,
       b.seats,
       b.seat_labels,
       b.boarding_point,
       b.dropping_point,
       b.addons_json,
       b.addons_inr,
       b.total_paid_inr,
       b.payment_method,
       b.promo_code,
       b.transferred_from_email,
       b.checked_in_at,
       b.created_at
     FROM bookings b
     JOIN users u ON u.id = b.user_id
     WHERE b.event_id = $1 AND b.status = 'CONFIRMED'
     ORDER BY b.created_at ASC`,
    [input.eventId]
  );

  const headers = [
    'Ticket Code',
    'Attendee Name',
    'Attendee Email',
    'Seats',
    'Seat Labels',
    'Boarding Point',
    'Dropping Point',
    'Add-Ons',
    'Add-Ons INR',
    'Total Paid INR',
    'Payment Method',
    'Promo Code',
    'Transferred From',
    'Check-In Status',
    'Checked In At',
    'Booked At',
  ];

  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rowsRes.rows) {
    const rawLabels = normalizeSeatLabels(row.seat_labels);
    const resolved = resolveSeatPricingAndLabels(
      event.capacity,
      event.price_inr,
      event,
      row.seats,
      rawLabels
    );
    const seatLabelText =
      resolved.seatDisplayLabels.length > 0
        ? resolved.seatDisplayLabels.join(' | ')
        : `${row.seats} seat(s)`;
    const addonsText = normalizeStoredAddons(row.addons_json)
      .map((a) => `${a.name} (₹${a.price_inr})`)
      .join(' | ');
    const rawCode = (row.ticket_code || row.booking_id.slice(0, 8)).trim().toUpperCase();
    const formattedTicketCode = rawCode
      ? rawCode.startsWith('EVT-')
        ? rawCode
        : `EVT-${rawCode}`
      : '';

    lines.push(
      [
        formattedTicketCode,
        row.attendee_name,
        row.attendee_email,
        row.seats,
        seatLabelText,
        row.boarding_point ?? '',
        row.dropping_point ?? '',
        addonsText || 'None',
        row.addons_inr ?? 0,
        row.total_paid_inr ?? 0,
        row.payment_method ?? 'FREE',
        row.promo_code ?? '',
        row.transferred_from_email ?? '',
        row.checked_in_at ? 'CHECKED_IN' : 'PENDING_GATE',
        row.checked_in_at ? new Date(row.checked_in_at).toISOString() : '',
        new Date(row.created_at).toISOString(),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  const slug = event.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

  return {
    filename: `eventra-attendees-${slug || 'event'}.csv`,
    csv: lines.join('\r\n'),
  };
}

export interface StressTestWorkerResult {
  request_index: number;
  outcome: 'WON' | 'REJECTED';
  http_status: number;
  duration_ms: number;
  seats_requested: number;
  hold_id?: string;
  code: string;
  message: string;
}

export interface StressTestReport {
  event_id: string;
  event_name: string;
  capacity: number;
  before_available: number;
  seats_per_request: number;
  total_requests: number;
  winners_count: number;
  rejected_count: number;
  seats_captured: number;
  peak_active_holds: number;
  peak_confirmed_bookings: number;
  peak_available_seats: number;
  oversold_seats: number;
  zero_oversell_verified: boolean;
  auto_released: boolean;
  total_elapsed_ms: number;
  results: StressTestWorkerResult[];
}

/**
 * Runs up to 25 simultaneous Promise workers against the real PostgreSQL FOR UPDATE
 * hold engine to prove zero oversells under contention, with optional post-test cleanup.
 */
export async function runConcurrencyStressTest(
  pool: Pool,
  input: {
    eventId: string;
    userId: string;
    concurrency?: number;
    seatsPerRequest?: number;
    autoRelease?: boolean;
  }
): Promise<StressTestReport> {
  assertUuid(input.eventId, 'eventId');
  const concurrency = Math.min(25, Math.max(2, Number(input.concurrency) || 25));
  const seatsPerRequest = Math.min(10, Math.max(1, Number(input.seatsPerRequest) || 1));
  const autoRelease = input.autoRelease !== false;

  const beforeEvent = await getEventById(pool, input.eventId);

  const raceStart = performance.now();
  const winnerHoldIds: string[] = [];

  const workers = Array.from({ length: concurrency }, async (_, idx): Promise<StressTestWorkerResult> => {
    const start = performance.now();
    try {
      const res = await placeHold(pool, {
        eventId: input.eventId,
        userId: input.userId,
        seats: seatsPerRequest,
        ttlSeconds: 30,
      });
      winnerHoldIds.push(res.hold.id);
      return {
        request_index: idx + 1,
        outcome: 'WON',
        http_status: 201,
        duration_ms: Math.round(performance.now() - start),
        seats_requested: seatsPerRequest,
        hold_id: res.hold.id,
        code: 'HOLD_LOCKED',
        message: `Secured ${seatsPerRequest} seat(s) under row lock`,
      };
    } catch (err) {
      const durationMs = Math.round(performance.now() - start);
      if (err instanceof AppError) {
        return {
          request_index: idx + 1,
          outcome: 'REJECTED',
          http_status: err.status,
          duration_ms: durationMs,
          seats_requested: seatsPerRequest,
          code: err.code,
          message: err.message,
        };
      }
      return {
        request_index: idx + 1,
        outcome: 'REJECTED',
        http_status: 500,
        duration_ms: durationMs,
        seats_requested: seatsPerRequest,
        code: 'UNEXPECTED_ERROR',
        message: 'Unexpected lock contention error',
      };
    }
  });

  const results = await Promise.all(workers);
  const totalElapsedMs = Math.round(performance.now() - raceStart);

  const peakReport = await reconcileEvent(pool, input.eventId);
  const oversoldSeats = Math.max(
    0,
    peakReport.active_holds + peakReport.confirmed_bookings - peakReport.capacity
  );

  if (autoRelease && winnerHoldIds.length > 0) {
    await pool.query(
      `UPDATE holds
       SET status = 'CANCELLED', updated_at = NOW()
       WHERE id = ANY($1::uuid[]) AND status = 'ACTIVE'`,
      [winnerHoldIds]
    );
  }

  const winnersCount = results.filter((r) => r.outcome === 'WON').length;
  const rejectedCount = results.length - winnersCount;

  return {
    event_id: beforeEvent.id,
    event_name: beforeEvent.name,
    capacity: peakReport.capacity,
    before_available: beforeEvent.available_seats,
    seats_per_request: seatsPerRequest,
    total_requests: concurrency,
    winners_count: winnersCount,
    rejected_count: rejectedCount,
    seats_captured: winnersCount * seatsPerRequest,
    peak_active_holds: peakReport.active_holds,
    peak_confirmed_bookings: peakReport.confirmed_bookings,
    peak_available_seats: peakReport.available_seats,
    oversold_seats: oversoldSeats,
    zero_oversell_verified: peakReport.reconciled && oversoldSeats === 0,
    auto_released: autoRelease,
    total_elapsed_ms: totalElapsedMs,
    results,
  };
}
