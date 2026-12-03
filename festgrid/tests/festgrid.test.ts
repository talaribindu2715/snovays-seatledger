import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { createApp } from '../server/src/app';
import { loadEnv } from '../server/src/config/env';
import { createPool, runSchemaMigration } from '../server/src/db/pool';

async function api<T = Record<string, unknown>>(
  baseUrl: string,
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; body: T }> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : {}) as T };
}

async function registerUser(
  baseUrl: string,
  tag: string,
  role: 'ATTENDEE' | 'ORGANIZER' = 'ATTENDEE'
) {
  const id = crypto.randomUUID().slice(0, 8);
  const res = await api<{ user: { id: string; email: string; role: string }; token: string }>(
    baseUrl,
    '/api/auth/register',
    {
      method: 'POST',
      body: {
        fullName: `Test ${tag}`,
        email: `${tag}-${id}@festgrid.test`,
        password: 'password123',
        role,
      },
    }
  );
  assert.equal(res.status, 201);
  return res.body;
}

async function main() {
  const env = loadEnv({ NODE_ENV: 'test', PORT: 0 });
  await runSchemaMigration(env.DATABASE_URL, env.DB_SCHEMA);
  const pool = createPool(env.DATABASE_URL, env.DB_SCHEMA);

  const app = createApp(pool, env);
  const server = await new Promise<http.Server>((resolve) => {
    const srv = app.listen(0, () => resolve(srv));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  console.log(`Running FestGrid tests against ${baseUrl} (schema: ${env.DB_SCHEMA})`);

  const createdEventIds: string[] = [];
  const createdUserIds: string[] = [];

  try {
    const organizer = await registerUser(baseUrl, 'org', 'ORGANIZER');
    createdUserIds.push(organizer.user.id);

    const attendee1 = await registerUser(baseUrl, 'att1', 'ATTENDEE');
    const attendee2 = await registerUser(baseUrl, 'att2', 'ATTENDEE');
    createdUserIds.push(attendee1.user.id, attendee2.user.id);

    // RBAC: Attendee cannot create event
    const forbiddenCreate = await api(baseUrl, '/api/events', {
      method: 'POST',
      token: attendee1.token,
      body: {
        title: 'Unauthorized Event',
        category: 'Tech',
        venue: 'Hall A',
        eventDate: new Date(Date.now() + 86400_000).toISOString(),
        totalCapacity: 10,
        maxPerUser: 2,
      },
    });
    assert.equal(forbiddenCreate.status, 403);

    // Organizer creates 5-seat event (max 2 per user)
    const evRes = await api<{ event: { id: string; available_capacity: number } }>(
      baseUrl,
      '/api/events',
      {
        method: 'POST',
        token: organizer.token,
        body: {
          title: 'FestGrid Concurrency Bash',
          category: 'Tech',
          venue: 'Main Arena',
          eventDate: new Date(Date.now() + 86400_000).toISOString(),
          totalCapacity: 5,
          maxPerUser: 2,
          passLabel: 'VIP Pass',
          status: 'PUBLISHED',
        },
      }
    );
    assert.equal(evRes.status, 201);
    const eventId = evRes.body.event.id;
    createdEventIds.push(eventId);

    // 12 concurrent 1-pass bookings on a 5-seat event -> exactly 5 succeed, 7 fail with 409
    const rushUsers = await Promise.all(
      Array.from({ length: 12 }, (_, idx) => registerUser(baseUrl, `rush-${idx}`, 'ATTENDEE'))
    );
    rushUsers.forEach((u) => createdUserIds.push(u.user.id));

    const rushResults = await Promise.all(
      rushUsers.map((u) =>
        api<{ booking?: { id: string; pass_code: string } }>(baseUrl, '/api/bookings', {
          method: 'POST',
          token: u.token,
          body: { eventId, quantity: 1 },
        })
      )
    );

    const okBookings = rushResults.filter((r) => r.status === 201);
    const conflictBookings = rushResults.filter((r) => r.status === 409);
    assert.equal(okBookings.length, 5, `Expected 5 bookings, got ${okBookings.length}`);
    assert.equal(conflictBookings.length, 7);

    // Cancel 1 booking -> capacity restores to 1, allowing attendee1 to book 1 pass
    const firstOkIdx = rushResults.findIndex((r) => r.status === 201);
    const firstBookingId = rushResults[firstOkIdx].body.booking!.id;
    const cancelRes = await api<{ event: { available_capacity: number } }>(
      baseUrl,
      `/api/bookings/${firstBookingId}/cancel`,
      { method: 'POST', token: rushUsers[firstOkIdx].token }
    );
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.event.available_capacity, 1);

    // Attendee1 books 1 pass -> capacity becomes 0
    const att1Book = await api<{ booking: { id: string; pass_code: string } }>(
      baseUrl,
      '/api/bookings',
      { method: 'POST', token: attendee1.token, body: { eventId, quantity: 1 } }
    );
    assert.equal(att1Book.status, 201);

    // Controlled transfer: attendee1 -> attendee2, organizer approves
    const transferReq = await api<{ transfer: { id: string } }>(baseUrl, '/api/transfers', {
      method: 'POST',
      token: attendee1.token,
      body: { bookingId: att1Book.body.booking.id, toUserEmail: attendee2.user.email },
    });
    assert.equal(transferReq.status, 201);

    const approveRes = await api<{
      transfer: { status: string };
      newBooking: { pass_code: string };
    }>(baseUrl, `/api/transfers/${transferReq.body.transfer.id}/review`, {
      method: 'POST',
      token: organizer.token,
      body: { decision: 'APPROVED' },
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.transfer.status, 'APPROVED');
    const transferredPassCode = approveRes.body.newBooking.pass_code;

    // Gate check-in: first check-in succeeds (200), duplicate check-in rejected (409)
    const checkin1 = await api(baseUrl, '/api/checkin/verify', {
      method: 'POST',
      token: organizer.token,
      body: { passCode: transferredPassCode },
    });
    assert.equal(checkin1.status, 200);

    const checkinDup = await api(baseUrl, '/api/checkin/verify', {
      method: 'POST',
      token: organizer.token,
      body: { passCode: transferredPassCode },
    });
    assert.equal(checkinDup.status, 409);

    // Old transferred pass code cannot check in
    const checkinOld = await api(baseUrl, '/api/checkin/verify', {
      method: 'POST',
      token: organizer.token,
      body: { passCode: att1Book.body.booking.pass_code },
    });
    assert.equal(checkinOld.status, 409);

    console.log('ALL FESTGRID INTEGRATION TESTS PASSED!');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (createdEventIds.length > 0) {
      await pool.query(`DELETE FROM pass_transfers WHERE booking_id IN (SELECT id FROM bookings WHERE event_id = ANY($1::uuid[]))`, [createdEventIds]);
      await pool.query(`DELETE FROM bookings WHERE event_id = ANY($1::uuid[])`, [createdEventIds]);
      await pool.query(`DELETE FROM events WHERE id = ANY($1::uuid[])`, [createdEventIds]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE actor_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    await pool.end();
  }
}

main().catch((err) => {
  console.error('FestGrid test suite failed:', err);
  process.exit(1);
});
