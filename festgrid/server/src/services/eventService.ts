import crypto from 'crypto';
import { Pool } from 'pg';
import { withTransaction } from '../db/pool.js';
import { AuthUser, EventCategory, EventRecord, EventStatus } from '../types/index.js';
import { writeAuditLog } from '../utils/audit.js';
import { AppError, assertUuid } from '../utils/errors.js';

function slugify(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);
  const suffix = crypto.randomBytes(3).toString('hex');
  return `${base || 'event'}-${suffix}`;
}

export async function listPublishedEvents(
  pool: Pool,
  filters: { search?: string; category?: string; availableOnly?: boolean }
): Promise<EventRecord[]> {
  const conditions: string[] = [`e.status = 'PUBLISHED'`];
  const params: unknown[] = [];

  if (filters.search && filters.search.trim()) {
    params.push(`%${filters.search.trim()}%`);
    conditions.push(`(e.title ILIKE $${params.length} OR e.venue ILIKE $${params.length} OR e.description ILIKE $${params.length})`);
  }

  if (filters.category && filters.category !== 'ALL') {
    params.push(filters.category);
    conditions.push(`e.category = $${params.length}`);
  }

  if (filters.availableOnly) {
    conditions.push(`e.available_capacity > 0`);
  }

  const res = await pool.query<EventRecord>(
    `SELECT e.*, u.full_name AS organizer_name
     FROM events e
     JOIN users u ON u.id = e.organizer_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY e.event_date ASC, e.created_at DESC`,
    params
  );
  return res.rows;
}

export async function listManageableEvents(pool: Pool, actor: AuthUser): Promise<EventRecord[]> {
  const isAdmin = actor.role === 'ADMIN';
  const res = await pool.query<EventRecord>(
    `SELECT e.*, u.full_name AS organizer_name
     FROM events e
     JOIN users u ON u.id = e.organizer_id
     ${isAdmin ? '' : 'WHERE e.organizer_id = $1'}
     ORDER BY e.created_at DESC`,
    isAdmin ? [] : [actor.id]
  );
  return res.rows;
}

export async function getEventById(
  pool: Pool,
  eventId: string,
  actor?: AuthUser
): Promise<EventRecord> {
  assertUuid(eventId, 'eventId');
  const res = await pool.query<EventRecord>(
    `SELECT e.*, u.full_name AS organizer_name
     FROM events e
     JOIN users u ON u.id = e.organizer_id
     WHERE e.id = $1`,
    [eventId]
  );

  const event = res.rows[0];
  if (!event) {
    throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }

  const canViewDraft =
    event.status === 'PUBLISHED' ||
    (actor && (actor.role === 'ADMIN' || actor.id === event.organizer_id));

  if (!canViewDraft) {
    throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found');
  }

  return event;
}

export async function createEvent(
  pool: Pool,
  organizerId: string,
  input: {
    title: string;
    description: string;
    category: EventCategory;
    venue: string;
    eventDate: string;
    totalCapacity: number;
    maxPerUser: number;
    passLabel: string;
    status: EventStatus;
  }
): Promise<EventRecord> {
  const parsedDate = new Date(input.eventDate);
  if (Number.isNaN(parsedDate.getTime())) {
    throw new AppError(400, 'INVALID_DATE', 'Valid eventDate is required');
  }

  return withTransaction(pool, async (client) => {
    const slug = slugify(input.title);
    const res = await client.query<EventRecord>(
      `WITH inserted AS (
         INSERT INTO events (
           organizer_id, title, slug, description, category, venue,
           event_date, total_capacity, available_capacity, max_per_user, pass_label, status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9, $10, $11)
         RETURNING *
       )
       SELECT i.*, u.full_name AS organizer_name
       FROM inserted i
       JOIN users u ON u.id = i.organizer_id`,
      [
        organizerId,
        input.title.trim(),
        slug,
        input.description.trim(),
        input.category,
        input.venue.trim(),
        parsedDate.toISOString(),
        input.totalCapacity,
        input.maxPerUser,
        input.passLabel.trim() || 'General Pass',
        input.status,
      ]
    );

    const event = res.rows[0];
    await writeAuditLog(client, {
      actorId: organizerId,
      action: 'EVENT_CREATED',
      entityType: 'event',
      entityId: event.id,
      metadata: { title: event.title, total_capacity: event.total_capacity, status: event.status },
    });
    return event;
  });
}

export async function updateEvent(
  pool: Pool,
  eventId: string,
  actor: AuthUser,
  input: Partial<{
    title: string;
    description: string;
    category: EventCategory;
    venue: string;
    eventDate: string;
    totalCapacity: number;
    maxPerUser: number;
    passLabel: string;
    status: EventStatus;
  }>
): Promise<EventRecord> {
  assertUuid(eventId, 'eventId');

  return withTransaction(pool, async (client) => {
    const lockRes = await client.query<EventRecord>(
      `SELECT * FROM events WHERE id = $1 FOR UPDATE`,
      [eventId]
    );
    const existing = lockRes.rows[0];
    if (!existing) {
      throw new AppError(404, 'EVENT_NOT_FOUND', 'Event not found');
    }

    if (actor.role !== 'ADMIN' && existing.organizer_id !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'You can only edit your own events');
    }

    const soldSeats = existing.total_capacity - existing.available_capacity;
    const nextTotal = input.totalCapacity ?? existing.total_capacity;
    if (nextTotal < soldSeats) {
      throw new AppError(
        409,
        'CAPACITY_BELOW_BOOKED',
        `Cannot reduce capacity to ${nextTotal}; ${soldSeats} pass(es) are already booked`
      );
    }

    const nextAvailable = nextTotal - soldSeats;
    let nextDate = existing.event_date;
    if (input.eventDate !== undefined) {
      const parsed = new Date(input.eventDate);
      if (Number.isNaN(parsed.getTime())) {
        throw new AppError(400, 'INVALID_DATE', 'Valid eventDate is required');
      }
      nextDate = parsed.toISOString();
    }

    const updateRes = await client.query<EventRecord>(
      `WITH updated AS (
         UPDATE events
         SET title = $2,
             description = $3,
             category = $4,
             venue = $5,
             event_date = $6,
             total_capacity = $7,
             available_capacity = $8,
             max_per_user = $9,
             pass_label = $10,
             status = $11,
             updated_at = NOW()
         WHERE id = $1
         RETURNING *
       )
       SELECT u2.*, usr.full_name AS organizer_name
       FROM updated u2
       JOIN users usr ON usr.id = u2.organizer_id`,
      [
        eventId,
        input.title?.trim() ?? existing.title,
        input.description?.trim() ?? existing.description,
        input.category ?? existing.category,
        input.venue?.trim() ?? existing.venue,
        nextDate,
        nextTotal,
        nextAvailable,
        input.maxPerUser ?? existing.max_per_user,
        input.passLabel?.trim() ?? existing.pass_label,
        input.status ?? existing.status,
      ]
    );

    const updated = updateRes.rows[0];
    await writeAuditLog(client, {
      actorId: actor.id,
      action: 'EVENT_UPDATED',
      entityType: 'event',
      entityId: eventId,
      metadata: { status: updated.status, total_capacity: updated.total_capacity },
    });
    return updated;
  });
}
