import crypto from 'crypto';
import { Pool, PoolClient } from 'pg';
import { AppError, assertUuid } from '../db/errors';
import { withTransaction } from '../db/pool';
import {
  computeEventInventory,
  EventInventory,
  expireEventHolds,
  lockEventAndExpireHolds,
  notifyWaitlistIfSeatsOpen,
} from './eventInventory';
import { BookingEmailContext } from './emailService';
import {
  SelectedAddonItem,
  normalizeSelectedAddons,
  normalizeStoredAddons,
} from './bookingExtras';
import {
  generateSeatSlots,
  normalizeSeatLabels,
  resolveSeatPricingAndLabels,
} from './seatMap';

export interface HoldRow {
  id: string;
  event_id: string;
  user_id: string;
  seats: number;
  seat_labels: string[];
  boarding_point?: string | null;
  dropping_point?: string | null;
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
  seat_labels: string[];
  addons_json?: SelectedAddonItem[];
  addons_inr?: number;
  boarding_point?: string | null;
  dropping_point?: string | null;
  transferred_from_email?: string | null;
  promo_code: string | null;
  discount_inr: number;
  total_paid_inr: number;
  payment_method: string;
  ticket_code: string | null;
  checked_in_at: string | null;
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
  input: {
    eventId: string;
    userId: string;
    seats: number;
    seatLabels?: string[];
    boardingPoint?: string;
    droppingPoint?: string;
    ttlSeconds: number;
  }
): Promise<PlaceHoldResult> {
  assertUuid(input.eventId, 'eventId');
  const normalizedLabels = normalizeSeatLabels(input.seatLabels);
  const boardingPoint = input.boardingPoint?.trim() || null;
  const droppingPoint = input.droppingPoint?.trim() || null;
  const seats = Number(input.seats);
  if (!Number.isInteger(seats) || seats < 1) {
    throw new AppError(400, 'INVALID_SEATS', 'Requested seats must be an integer >= 1');
  }
  if (normalizedLabels.length > 0 && normalizedLabels.length !== seats) {
    throw new AppError(
      400,
      'INVALID_SEAT_LABELS',
      'Requested seat count must match selected seat labels'
    );
  }

  return withTransaction(pool, async (client) => {
    const event = await lockEventAndExpireHolds(client, input.eventId);
    const layoutMeta = {
      category: event.category,
      name: event.name,
      description: event.description,
      venue: event.venue,
    };

    if (normalizedLabels.length > 0) {
      const validSet = new Set(
        generateSeatSlots(event.capacity, layoutMeta, event.price_inr).map((s) => s.label)
      );
      const invalid = normalizedLabels.filter((l) => !validSet.has(l));
      if (invalid.length > 0) {
        throw new AppError(
          400,
          'INVALID_SEAT_LABELS',
          `Invalid seat label(s): ${invalid.join(', ')}`
        );
      }

      const occupiedRes = await client.query<{ seat_labels: unknown }>(
        `SELECT seat_labels FROM holds
         WHERE event_id = $1 AND status = 'ACTIVE' AND expires_at > NOW()
         UNION ALL
         SELECT seat_labels FROM bookings
         WHERE event_id = $1 AND status = 'CONFIRMED'`,
        [input.eventId]
      );
      const occupied = new Set<string>();
      for (const row of occupiedRes.rows) {
        for (const lbl of normalizeSeatLabels(row.seat_labels)) {
          occupied.add(lbl);
        }
      }
      const conflicts = normalizedLabels.filter((l) => occupied.has(l));
      if (conflicts.length > 0) {
        throw new AppError(
          409,
          'SEAT_UNAVAILABLE',
          `Seat(s) ${conflicts.join(', ')} are already held or booked`
        );
      }
    }

    const currentInv = await computeEventInventory(client, input.eventId, event.capacity);

    if (currentInv.active_holds + currentInv.confirmed_bookings + seats > event.capacity) {
      throw new AppError(
        409,
        'INSUFFICIENT_SEATS',
        `Only ${currentInv.available_seats} seat(s) available; requested ${seats}`
      );
    }

    const holdRes = await client.query<HoldRow>(
      `INSERT INTO holds (event_id, user_id, seats, seat_labels, boarding_point, dropping_point, status, expires_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, 'ACTIVE', NOW() + ($7 * INTERVAL '1 second'))
       RETURNING id, event_id, user_id, seats, seat_labels, boarding_point, dropping_point, status, expires_at, created_at, updated_at`,
      [
        input.eventId,
        input.userId,
        seats,
        JSON.stringify(normalizedLabels),
        boardingPoint,
        droppingPoint,
        input.ttlSeconds,
      ]
    );

    // Mark any active or notified waitlist entry for this user & event as fulfilled
    await client.query(
      `UPDATE event_waitlist
       SET status = 'FULFILLED', updated_at = NOW()
       WHERE event_id = $1 AND user_id = $2 AND status IN ('WAITING', 'NOTIFIED')`,
      [input.eventId, input.userId]
    );

    const resolved = resolveSeatPricingAndLabels(
      event.capacity,
      event.price_inr,
      layoutMeta,
      seats,
      normalizedLabels
    );
    const inventory = await computeEventInventory(client, input.eventId, event.capacity);
    return {
      hold: {
        ...holdRes.rows[0],
        seat_display_labels: resolved.seatDisplayLabels,
        computed_subtotal_inr: resolved.subtotalInr,
      } as HoldRow,
      inventory,
    };
  });
}

async function lockEventAndHold(
  client: PoolClient,
  holdId: string
): Promise<{
  event: {
    id: string;
    capacity: number;
    price_inr: number;
    category: string;
    name: string;
    description: string;
    venue: string;
  };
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
  const eventRes = await client.query<{
    id: string;
    capacity: number;
    price_inr: number;
    category: string;
    name: string;
    description: string;
    venue: string;
  }>(
    `SELECT id, capacity, price_inr, category, name, description, venue FROM events WHERE id = $1 FOR UPDATE`,
    [eventId]
  );
  const event = eventRes.rows[0];
  if (!event) {
    throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }

  const holdRes = await client.query<HoldRow & { is_expired: boolean }>(
    `SELECT id, event_id, user_id, seats, seat_labels, boarding_point, dropping_point,
            status, expires_at, created_at, updated_at,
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

function calculateCheckoutPricing(
  subtotalInputInr: number,
  promoCodeInput?: string,
  paymentMethodInput?: string
): {
  promoCode: string | null;
  discountInr: number;
  totalPaidInr: number;
  paymentMethod: string;
} {
  const subtotal = Math.max(0, subtotalInputInr);
  const normalizedPromo = (promoCodeInput ?? '').trim().toUpperCase();
  let discountInr = 0;

  if (normalizedPromo) {
    if (normalizedPromo === 'WELCOME100') {
      discountInr = Math.min(subtotal, 100);
    } else if (normalizedPromo === 'STUDENT20') {
      discountInr = Math.round(subtotal * 0.2);
    } else {
      throw new AppError(
        400,
        'INVALID_PROMO_CODE',
        `Promo code "${normalizedPromo}" is not valid. Try WELCOME100 or STUDENT20.`
      );
    }
  }

  const totalPaidInr = Math.max(0, subtotal - discountInr);
  const requestedMethod = (paymentMethodInput ?? '').trim().toUpperCase();
  let paymentMethod = totalPaidInr === 0 ? 'FREE' : requestedMethod || 'CARD';

  if (totalPaidInr === 0) {
    paymentMethod = 'FREE';
  } else if (!['UPI', 'CARD', 'NETBANKING'].includes(paymentMethod)) {
    throw new AppError(
      400,
      'INVALID_PAYMENT_METHOD',
      'Payment method must be UPI, CARD, or NETBANKING'
    );
  }

  return {
    promoCode: normalizedPromo || null,
    discountInr,
    totalPaidInr,
    paymentMethod,
  };
}

function generateTicketCode(): string {
  return `EVT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

/**
 * G3 & G4: Idempotently confirms a hold into a booking with strict ownership
 * and canonical lock ordering (events -> holds).
 */
export async function confirmHold(
  pool: Pool,
  input: {
    holdId: string;
    userId: string;
    idempotencyKey: string;
    promoCode?: string;
    paymentMethod?: string;
    addonIds?: string[];
    boardingPoint?: string;
    droppingPoint?: string;
  }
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

    const resolvedSeatPricing = resolveSeatPricingAndLabels(
      event.capacity,
      event.price_inr,
      event,
      hold.seats,
      hold.seat_labels
    );

    const { addons, addonsInr } = normalizeSelectedAddons(input.addonIds);
    const boardingPoint = input.boardingPoint?.trim() || hold.boarding_point || null;
    const droppingPoint = input.droppingPoint?.trim() || hold.dropping_point || null;

    const pricing = calculateCheckoutPricing(
      resolvedSeatPricing.subtotalInr + addonsInr,
      input.promoCode,
      input.paymentMethod
    );

    // Clean up any other expired holds on this event before computing inventory
    await expireEventHolds(client, event.id);

    const updatedHoldRes = await client.query<HoldRow>(
      `UPDATE holds
       SET status = 'CONFIRMED', updated_at = NOW()
       WHERE id = $1
       RETURNING id, event_id, user_id, seats, seat_labels, boarding_point, dropping_point, status, expires_at, created_at, updated_at`,
      [input.holdId]
    );

    const ticketCode = generateTicketCode();
    const seatLabels = normalizeSeatLabels(hold.seat_labels);

    const bookingRes = await client.query<BookingRow>(
      `INSERT INTO bookings (
         event_id, user_id, hold_id, seats, seat_labels,
         addons_json, addons_inr, boarding_point, dropping_point,
         promo_code, discount_inr, total_paid_inr, payment_method, ticket_code, status
       )
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9, $10, $11, $12, $13, $14, 'CONFIRMED')
       RETURNING id, event_id, user_id, hold_id, seats, seat_labels,
                 addons_json, addons_inr, boarding_point, dropping_point, transferred_from_email,
                 promo_code, discount_inr, total_paid_inr, payment_method,
                 ticket_code, checked_in_at, status, created_at, updated_at`,
      [
        event.id,
        input.userId,
        input.holdId,
        hold.seats,
        JSON.stringify(seatLabels),
        JSON.stringify(addons),
        addonsInr,
        boardingPoint,
        droppingPoint,
        pricing.promoCode,
        pricing.discountInr,
        pricing.totalPaidInr,
        pricing.paymentMethod,
        ticketCode,
      ]
    );

    await client.query(
      `UPDATE event_waitlist
       SET status = 'FULFILLED', updated_at = NOW()
       WHERE event_id = $1 AND user_id = $2 AND status IN ('WAITING', 'NOTIFIED')`,
      [event.id, input.userId]
    );

    const inventory = await computeEventInventory(client, event.id, event.capacity);
    const bookingRow = bookingRes.rows[0];
    const body = {
      booking: {
        ...bookingRow,
        addons_json: normalizeStoredAddons(bookingRow.addons_json),
        seat_display_labels: resolvedSeatPricing.seatDisplayLabels,
      },
      hold: {
        ...updatedHoldRes.rows[0],
        seat_display_labels: resolvedSeatPricing.seatDisplayLabels,
      },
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
       RETURNING id, event_id, user_id, seats, seat_labels, boarding_point, dropping_point, status, expires_at, created_at, updated_at`,
      [input.holdId]
    );

    await expireEventHolds(client, event.id);
    const inventory = await computeEventInventory(client, event.id, event.capacity);
    await notifyWaitlistIfSeatsOpen(client, event.id, inventory.available_seats);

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
      `SELECT id, event_id, user_id, hold_id, seats, seat_labels,
              promo_code, discount_inr, total_paid_inr, payment_method,
              ticket_code, checked_in_at, status, created_at, updated_at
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
       RETURNING id, event_id, user_id, hold_id, seats, seat_labels,
                 addons_json, addons_inr, boarding_point, dropping_point, transferred_from_email,
                 promo_code, discount_inr, total_paid_inr, payment_method,
                 ticket_code, checked_in_at, status, created_at, updated_at`,
      [input.bookingId]
    );

    const inventory = await computeEventInventory(client, event.id, event.capacity);
    await notifyWaitlistIfSeatsOpen(client, event.id, inventory.available_seats);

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
         h.id, h.event_id, h.user_id, h.seats, h.seat_labels,
         h.boarding_point, h.dropping_point,
         h.status, h.expires_at, h.created_at, h.updated_at,
         e.name AS event_name, e.description AS event_description, e.venue AS event_venue, e.city AS event_city,
         e.category AS event_category, e.price_inr AS event_price_inr, e.capacity AS event_capacity, e.event_date
       FROM holds h
       JOIN events e ON e.id = h.event_id
       WHERE h.user_id = $1
       ORDER BY h.created_at DESC`,
      [userId]
    );

    const bookingsRes = await client.query(
      `SELECT
         b.id, b.event_id, b.user_id, b.hold_id, h.created_at AS hold_created_at,
         b.seats, b.seat_labels,
         b.addons_json, b.addons_inr, b.boarding_point, b.dropping_point, b.transferred_from_email,
         b.promo_code, b.discount_inr, b.total_paid_inr, b.payment_method,
         b.ticket_code, b.checked_in_at, b.status, b.created_at, b.updated_at,
         e.name AS event_name, e.description AS event_description, e.venue AS event_venue, e.city AS event_city,
         e.category AS event_category, e.price_inr AS event_price_inr, e.capacity AS event_capacity, e.event_date,
         u.name AS attendee_name, u.email AS attendee_email
       FROM bookings b
       LEFT JOIN holds h ON h.id = b.hold_id
       JOIN events e ON e.id = b.event_id
       JOIN users u ON u.id = b.user_id
       WHERE b.user_id = $1
       ORDER BY b.created_at DESC`,
      [userId]
    );

    const enrichedHolds = holdsRes.rows.map((h) => {
      const resolved = resolveSeatPricingAndLabels(
        Number(h.event_capacity) || h.seats,
        Number(h.event_price_inr) || 0,
        {
          category: h.event_category,
          name: h.event_name,
          description: h.event_description,
          venue: h.event_venue,
        },
        Number(h.seats),
        h.seat_labels
      );
      return {
        ...h,
        seat_display_labels: resolved.seatDisplayLabels,
        computed_subtotal_inr: resolved.subtotalInr,
      };
    });

    const enrichedBookings = bookingsRes.rows.map((b) => {
      const resolved = resolveSeatPricingAndLabels(
        Number(b.event_capacity) || b.seats,
        Number(b.event_price_inr) || 0,
        {
          category: b.event_category,
          name: b.event_name,
          description: b.event_description,
          venue: b.event_venue,
        },
        Number(b.seats),
        b.seat_labels
      );
      return {
        ...b,
        addons_json: normalizeStoredAddons(b.addons_json),
        seat_display_labels: resolved.seatDisplayLabels,
      };
    });

    return {
      holds: enrichedHolds,
      bookings: enrichedBookings,
    };
  });
}

export interface CheckInResult {
  booking_id: string;
  event_id: string;
  event_name: string;
  event_venue: string;
  event_city: string;
  event_date: string;
  attendee_name: string;
  attendee_email: string;
  seats: number;
  seat_labels: string[];
  ticket_code: string;
  checked_in_at: string;
  status: 'CHECKED_IN';
}

/**
 * Atomically verifies a ticket_code and marks it CHECKED_IN once.
 * Only the event organizer can check in passes for their event.
 */
export async function checkInTicket(
  pool: Pool,
  input: { ticketCode: string; organizerUserId: string }
): Promise<CheckInResult> {
  const normalizedCode = input.ticketCode.trim().toUpperCase();
  if (!normalizedCode) {
    throw new AppError(400, 'MISSING_TICKET_CODE', 'Ticket code is required');
  }

  return withTransaction(pool, async (client) => {
    const res = await client.query<{
      booking_id: string;
      event_id: string;
      organizer_id: string;
      event_name: string;
      event_venue: string;
      event_city: string;
      event_date: string;
      attendee_name: string;
      attendee_email: string;
      seats: number;
      seat_labels: unknown;
      ticket_code: string;
      status: string;
      checked_in_at: string | null;
    }>(
      `SELECT
         b.id AS booking_id,
         b.event_id,
         e.organizer_id,
         e.name AS event_name,
         e.venue AS event_venue,
         e.city AS event_city,
         e.event_date,
         u.name AS attendee_name,
         u.email AS attendee_email,
         b.seats,
         b.seat_labels,
         b.ticket_code,
         b.status,
         b.checked_in_at
       FROM bookings b
       JOIN events e ON e.id = b.event_id
       JOIN users u ON u.id = b.user_id
       WHERE UPPER(b.ticket_code) = $1
       FOR UPDATE OF b`,
      [normalizedCode]
    );

    const row = res.rows[0];
    if (!row) {
      throw new AppError(
        404,
        'TICKET_NOT_FOUND',
        `No pass found for ticket code "${normalizedCode}"`
      );
    }

    if (row.organizer_id !== input.organizerUserId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only the organizer of this event can check in this pass'
      );
    }

    if (row.status !== 'CONFIRMED') {
      throw new AppError(
        409,
        'TICKET_CANCELLED',
        `Pass ${normalizedCode} cannot be checked in because its status is ${row.status}`
      );
    }

    if (row.checked_in_at) {
      throw new AppError(
        409,
        'ALREADY_CHECKED_IN',
        `Pass ${normalizedCode} was already checked in at ${new Date(row.checked_in_at).toLocaleString()}`
      );
    }

    const updated = await client.query<{ checked_in_at: string }>(
      `UPDATE bookings
       SET checked_in_at = NOW(), updated_at = NOW()
       WHERE id = $1
       RETURNING checked_in_at`,
      [row.booking_id]
    );

    return {
      booking_id: row.booking_id,
      event_id: row.event_id,
      event_name: row.event_name,
      event_venue: row.event_venue,
      event_city: row.event_city,
      event_date: row.event_date,
      attendee_name: row.attendee_name,
      attendee_email: row.attendee_email,
      seats: row.seats,
      seat_labels: normalizeSeatLabels(row.seat_labels),
      ticket_code: row.ticket_code,
      checked_in_at: updated.rows[0].checked_in_at,
      status: 'CHECKED_IN',
    };
  });
}

/**
 * Atomically transfers a CONFIRMED booking to another registered EVENTRA user,
 * rotating ticket_code so the previous QR pass is invalidated immediately.
 */
export async function transferBooking(
  pool: Pool,
  input: { bookingId: string; currentUserId: string; recipientEmail: string }
): Promise<{
  booking: BookingRow;
  recipient: { id: string; name: string; email: string };
}> {
  assertUuid(input.bookingId, 'bookingId');
  const recipientEmail = input.recipientEmail.trim().toLowerCase();
  if (!recipientEmail || !recipientEmail.includes('@')) {
    throw new AppError(400, 'INVALID_EMAIL', 'Please enter a valid recipient email address');
  }

  return withTransaction(pool, async (client) => {
    const recipientRes = await client.query<{ id: string; name: string; email: string }>(
      `SELECT id, name, email FROM users WHERE LOWER(email) = $1`,
      [recipientEmail]
    );
    const recipient = recipientRes.rows[0];
    if (!recipient) {
      throw new AppError(
        404,
        'RECIPIENT_NOT_FOUND',
        `No registered EVENTRA account found for "${recipientEmail}". Ask your friend to sign up first.`
      );
    }
    if (recipient.id === input.currentUserId) {
      throw new AppError(
        400,
        'CANNOT_TRANSFER_TO_SELF',
        'You already own this pass. Enter a friend’s registered email address.'
      );
    }

    const senderRes = await client.query<{ email: string }>(
      `SELECT email FROM users WHERE id = $1`,
      [input.currentUserId]
    );
    const senderEmail = senderRes.rows[0]?.email ?? '';

    const lookupRes = await client.query<{ event_id: string }>(
      `SELECT event_id FROM bookings WHERE id = $1`,
      [input.bookingId]
    );
    if (lookupRes.rows.length === 0) {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
    }

    // Canonical lock ordering: lock event first, then booking
    await lockEventAndExpireHolds(client, lookupRes.rows[0].event_id);

    const bookingRes = await client.query<BookingRow>(
      `SELECT id, event_id, user_id, hold_id, seats, seat_labels,
              addons_json, addons_inr, boarding_point, dropping_point, transferred_from_email,
              promo_code, discount_inr, total_paid_inr, payment_method,
              ticket_code, checked_in_at, status, created_at, updated_at
       FROM bookings
       WHERE id = $1
       FOR UPDATE`,
      [input.bookingId]
    );
    const booking = bookingRes.rows[0];
    if (!booking) {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
    }
    if (booking.user_id !== input.currentUserId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to transfer this booking');
    }
    if (booking.status !== 'CONFIRMED') {
      throw new AppError(
        409,
        'BOOKING_NOT_CONFIRMED',
        `Cannot transfer booking because its status is ${booking.status}`
      );
    }
    if (booking.checked_in_at) {
      throw new AppError(
        409,
        'ALREADY_CHECKED_IN',
        'Cannot transfer a pass that has already been checked in at the gate'
      );
    }

    const nextTicketCode = generateTicketCode();
    const updatedRes = await client.query<BookingRow>(
      `UPDATE bookings
       SET user_id = $1,
           ticket_code = $2,
           transferred_from_email = $3,
           updated_at = NOW()
       WHERE id = $4
       RETURNING id, event_id, user_id, hold_id, seats, seat_labels,
                 addons_json, addons_inr, boarding_point, dropping_point, transferred_from_email,
                 promo_code, discount_inr, total_paid_inr, payment_method,
                 ticket_code, checked_in_at, status, created_at, updated_at`,
      [recipient.id, nextTicketCode, senderEmail, input.bookingId]
    );

    const updated = updatedRes.rows[0];
    return {
      booking: {
        ...updated,
        addons_json: normalizeStoredAddons(updated.addons_json),
      },
      recipient,
    };
  });
}

/**
 * Reads booking, event, and attendee email metadata after a transaction commits.
 */
export async function getBookingEmailContext(
  pool: Pool,
  bookingId: string
): Promise<BookingEmailContext | null> {
  const res = await pool.query<{
    booking_id: string;
    user_email: string;
    user_name: string;
    event_name: string;
    event_venue: string;
    event_date: string;
    event_capacity: number;
    event_category: string;
    event_description: string;
    event_price_inr: number;
    seats: number;
    seat_labels: unknown;
    ticket_code: string | null;
    total_paid_inr: number;
    status: 'CONFIRMED' | 'CANCELLED';
  }>(
    `SELECT
       b.id AS booking_id,
       u.email AS user_email,
       u.name AS user_name,
       e.name AS event_name,
       e.venue AS event_venue,
       e.event_date,
       e.capacity AS event_capacity,
       COALESCE(e.category, 'General') AS event_category,
       e.description AS event_description,
       COALESCE(e.price_inr, 0) AS event_price_inr,
       b.seats,
       b.seat_labels,
       b.ticket_code,
       b.total_paid_inr,
       b.status
     FROM bookings b
     JOIN users u ON u.id = b.user_id
     JOIN events e ON e.id = b.event_id
     WHERE b.id = $1`,
    [bookingId]
  );

  const row = res.rows[0];
  if (!row) return null;

  const rawLabels = normalizeSeatLabels(row.seat_labels);
  const resolvedSeats = resolveSeatPricingAndLabels(
    row.event_capacity,
    row.event_price_inr,
    {
      name: row.event_name,
      category: row.event_category,
      venue: row.event_venue,
      description: row.event_description,
    },
    row.seats,
    rawLabels
  );

  return {
    bookingId: row.booking_id,
    userEmail: row.user_email,
    userName: row.user_name,
    eventName: row.event_name,
    eventVenue: row.event_venue,
    eventDate: row.event_date,
    seats: row.seats,
    seatLabels:
      resolvedSeats.seatDisplayLabels.length > 0 ? resolvedSeats.seatDisplayLabels : rawLabels,
    ticketCode: row.ticket_code,
    totalPaidInr: row.total_paid_inr,
    status: row.status,
  };
}

/**
 * G2: Background sweeper that marks expired ACTIVE holds as EXPIRED.
 */
export async function sweepExpiredHolds(pool: Pool): Promise<number> {
  return withTransaction(pool, async (client) => {
    const res = await client.query<{ event_id: string }>(
      `UPDATE holds
       SET status = 'EXPIRED', updated_at = NOW()
       WHERE status = 'ACTIVE' AND expires_at <= NOW()
       RETURNING event_id`
    );
    const expiredCount = res.rowCount ?? 0;
    if (expiredCount > 0) {
      const eventIds = Array.from(new Set(res.rows.map((r) => r.event_id)));
      for (const eid of eventIds) {
        await notifyWaitlistIfSeatsOpen(client, eid);
      }
    }
    return expiredCount;
  });
}
