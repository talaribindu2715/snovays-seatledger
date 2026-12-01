import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { createApp } from '../server/app';
import { loadConfig } from '../server/config';
import { createPool, runSchemaMigration } from '../server/db/pool';

interface HttpResult<T = Record<string, unknown>> {
  status: number;
  headers: Headers;
  body: T;
}

async function api<T = Record<string, unknown>>(
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    token?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } = {}
): Promise<HttpResult<T>> {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  const body = (text ? JSON.parse(text) : {}) as T;
  return { status: res.status, headers: res.headers, body };
}

async function signupUser(baseUrl: string, tag: string) {
  const unique = `${tag}-${crypto.randomUUID().slice(0, 8)}`;
  const res = await api<{ user: { id: string; email: string; name: string }; token: string }>(
    baseUrl,
    '/api/auth/signup',
    {
      method: 'POST',
      body: {
        email: `${unique}@example.com`,
        name: `User ${unique}`,
        password: 'password123',
      },
    }
  );
  assert.equal(res.status, 201, `Expected 201 on signup, got ${res.status}`);
  return res.body;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const config = loadConfig({
    nodeEnv: 'test',
    holdTtlSeconds: 2,
    sweepIntervalMs: 500,
    port: 0,
  });

  const pool = createPool(config.databaseUrl);
  await runSchemaMigration(pool);

  const app = createApp(pool, config);
  const server = await new Promise<http.Server>((resolve) => {
    const srv = app.listen(0, () => resolve(srv));
  });

  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`Running guarantee suite against ${baseUrl} (HOLD_TTL_SECONDS=2)`);

  const createdUserIds: string[] = [];
  const createdEventIds: string[] = [];

  const createTestUser = async (tag: string) => {
    const auth = await signupUser(baseUrl, tag);
    createdUserIds.push(auth.user.id);
    return auth;
  };

  try {
    // -----------------------------------------------------------------------
    // G1: Zero Overselling under Concurrent Load
    // -----------------------------------------------------------------------
    console.log('Testing G1: 30 concurrent 1-seat holds on a 10-seat event...');
    const organizer = await createTestUser('org-g1');
    const g1EventRes = await api<{ event: { id: string; capacity: number } }>(
      baseUrl,
      '/api/events',
      {
        method: 'POST',
        token: organizer.token,
        body: {
          name: 'G1 Rush Concert',
          venue: 'Main Stage',
          description: 'Concurrency stress test',
          event_date: new Date(Date.now() + 86400_000).toISOString(),
          capacity: 10,
        },
      }
    );
    assert.equal(g1EventRes.status, 201);
    const g1EventId = g1EventRes.body.event.id;
    createdEventIds.push(g1EventId);

    const rushUsers = await Promise.all(
      Array.from({ length: 30 }, (_, idx) => createTestUser(`g1-u${idx}`))
    );

    const holdResponses = await Promise.all(
      rushUsers.map((u) =>
        api<{ hold?: { id: string; seats: number } }>(
          baseUrl,
          `/api/events/${g1EventId}/holds`,
          {
            method: 'POST',
            token: u.token,
            body: { seats: 1 },
          }
        )
      )
    );

    const succeeded = holdResponses.filter((r) => r.status === 201);
    const conflicted = holdResponses.filter((r) => r.status === 409);

    assert.equal(succeeded.length, 10, `Expected 10 holds to succeed, got ${succeeded.length}`);
    assert.equal(conflicted.length, 20, `Expected 20 holds to fail with 409, got ${conflicted.length}`);

    const g1Reconcile = await api<{
      capacity: number;
      active_holds: number;
      confirmed_bookings: number;
      available_seats: number;
      reconciled: boolean;
    }>(baseUrl, `/api/events/${g1EventId}/reconcile`, { token: organizer.token });
    assert.equal(g1Reconcile.status, 200);
    assert.equal(g1Reconcile.body.active_holds, 10);
    assert.equal(g1Reconcile.body.confirmed_bookings, 0);
    assert.equal(g1Reconcile.body.available_seats, 0);
    assert.equal(g1Reconcile.body.reconciled, true);
    console.log('  PASS G1: 10/30 succeeded, 20/30 got 409, 0 oversell.');

    // -----------------------------------------------------------------------
    // G2: Automatic Hold Expiration
    // -----------------------------------------------------------------------
    console.log('Testing G2: Waiting for 2s hold TTL to expire and release seats...');
    await sleep(2500);

    const g2Reconcile = await api<{
      active_holds: number;
      available_seats: number;
      expired_holds: number;
      reconciled: boolean;
    }>(baseUrl, `/api/events/${g1EventId}/reconcile`, { token: organizer.token });
    assert.equal(g2Reconcile.status, 200);
    assert.equal(g2Reconcile.body.active_holds, 0);
    assert.equal(g2Reconcile.body.available_seats, 10);
    assert.equal(g2Reconcile.body.expired_holds, 10);
    assert.equal(g2Reconcile.body.reconciled, true);

    // Attempting to confirm an expired hold must fail with 410 Gone
    const expiredHoldId = succeeded[0].body.hold!.id;
    const expiredHoldUserIdx = holdResponses.findIndex((r) => r.body.hold?.id === expiredHoldId);
    const confirmExpiredRes = await api(
      baseUrl,
      `/api/holds/${expiredHoldId}/confirm`,
      {
        method: 'POST',
        token: rushUsers[expiredHoldUserIdx].token,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
      }
    );
    assert.equal(confirmExpiredRes.status, 410);

    // Seats are bookable again
    const rebookRes = await api(baseUrl, `/api/events/${g1EventId}/holds`, {
      method: 'POST',
      token: rushUsers[0].token,
      body: { seats: 4 },
    });
    assert.equal(rebookRes.status, 201);
    console.log('  PASS G2: Expired holds released and seats became bookable again.');

    // -----------------------------------------------------------------------
    // G3: Idempotent Hold Confirmation
    // -----------------------------------------------------------------------
    console.log('Testing G3: 5 concurrent confirm retries with same Idempotency-Key...');
    const g3EventRes = await api<{ event: { id: string } }>(baseUrl, '/api/events', {
      method: 'POST',
      token: organizer.token,
      body: {
        name: 'G3 Idempotency Workshop',
        venue: 'Room 101',
        event_date: new Date(Date.now() + 86400_000).toISOString(),
        capacity: 5,
      },
    });
    const g3EventId = g3EventRes.body.event.id;
    createdEventIds.push(g3EventId);
    const userA = await createTestUser('g3-userA');

    const g3HoldRes = await api<{ hold: { id: string } }>(
      baseUrl,
      `/api/events/${g3EventId}/holds`,
      {
        method: 'POST',
        token: userA.token,
        body: { seats: 2 },
      }
    );
    assert.equal(g3HoldRes.status, 201);
    const holdAId = g3HoldRes.body.hold.id;
    const idempotencyKey = crypto.randomUUID();

    const confirmBurst = await Promise.all(
      Array.from({ length: 5 }, () =>
        api<{ booking: { id: string; seats: number } }>(
          baseUrl,
          `/api/holds/${holdAId}/confirm`,
          {
            method: 'POST',
            token: userA.token,
            headers: { 'Idempotency-Key': idempotencyKey },
          }
        )
      )
    );

    for (const res of confirmBurst) {
      assert.equal(res.status, 200, `Expected 200 on confirm, got ${res.status}`);
    }
    const bookingIds = new Set(confirmBurst.map((r) => r.body.booking.id));
    assert.equal(bookingIds.size, 1, 'Expected all 5 confirm retries to return the same booking ID');
    const bookingAId = confirmBurst[0].body.booking.id;

    // Sequential retry also replays stored response
    const replayRes = await api<{ booking: { id: string } }>(
      baseUrl,
      `/api/holds/${holdAId}/confirm`,
      {
        method: 'POST',
        token: userA.token,
        headers: { 'Idempotency-Key': idempotencyKey },
      }
    );
    assert.equal(replayRes.status, 200);
    assert.equal(replayRes.body.booking.id, bookingAId);
    assert.equal(replayRes.headers.get('x-idempotent-replay'), 'true');

    // Verify DB only has 1 booking row for holdAId
    const dbBookingCount = await pool.query<{ count: string }>(
      `SELECT COUNT(*) AS count FROM bookings WHERE hold_id = $1`,
      [holdAId]
    );
    assert.equal(Number(dbBookingCount.rows[0].count), 1);
    console.log('  PASS G3: 5 concurrent retries + sequential replay yielded 1 booking.');

    // -----------------------------------------------------------------------
    // G4: Strict Server-Side Ownership
    // -----------------------------------------------------------------------
    console.log('Testing G4: User B cannot confirm or cancel User A hold/booking...');
    const userB = await createTestUser('g4-userB');

    // Place a fresh active hold for User A
    const g4HoldRes = await api<{ hold: { id: string } }>(
      baseUrl,
      `/api/events/${g3EventId}/holds`,
      {
        method: 'POST',
        token: userA.token,
        body: { seats: 1 },
      }
    );
    assert.equal(g4HoldRes.status, 201);
    const holdA2Id = g4HoldRes.body.hold.id;

    const hijackConfirm = await api(baseUrl, `/api/holds/${holdA2Id}/confirm`, {
      method: 'POST',
      token: userB.token,
      headers: { 'Idempotency-Key': crypto.randomUUID() },
    });
    assert.equal(hijackConfirm.status, 403);

    const hijackCancelHold = await api(baseUrl, `/api/holds/${holdA2Id}/cancel`, {
      method: 'POST',
      token: userB.token,
    });
    assert.equal(hijackCancelHold.status, 403);

    const hijackCancelBooking = await api(baseUrl, `/api/bookings/${bookingAId}/cancel`, {
      method: 'POST',
      token: userB.token,
    });
    assert.equal(hijackCancelBooking.status, 403);
    console.log('  PASS G4: Cross-user confirm/cancel attempts all returned 403 Forbidden.');

    // -----------------------------------------------------------------------
    // G5: Exact Book Reconciliation across Mixed Operations
    // -----------------------------------------------------------------------
    console.log('Testing G5: Mixed holds, expirations, confirms, and cancellations...');
    const g5EventRes = await api<{ event: { id: string } }>(baseUrl, '/api/events', {
      method: 'POST',
      token: organizer.token,
      body: {
        name: 'G5 Reconciliation Bus',
        venue: 'Platform 4',
        event_date: new Date(Date.now() + 86400_000).toISOString(),
        capacity: 12,
      },
    });
    const g5EventId = g5EventRes.body.event.id;
    createdEventIds.push(g5EventId);

    // 1) Hold 2 seats -> let expire
    const hExpire = await api<{ hold: { id: string } }>(
      baseUrl,
      `/api/events/${g5EventId}/holds`,
      { method: 'POST', token: userA.token, body: { seats: 2 } }
    );
    assert.equal(hExpire.status, 201);
    await sleep(2400);

    // 2) Hold 4 seats -> confirm into booking
    const hConfirm = await api<{ hold: { id: string } }>(
      baseUrl,
      `/api/events/${g5EventId}/holds`,
      { method: 'POST', token: userA.token, body: { seats: 4 } }
    );
    assert.equal(hConfirm.status, 201);
    const bConfirm = await api<{ booking: { id: string } }>(
      baseUrl,
      `/api/holds/${hConfirm.body.hold.id}/confirm`,
      {
        method: 'POST',
        token: userA.token,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
      }
    );
    assert.equal(bConfirm.status, 200);

    // 3) Hold 3 seats -> cancel hold
    const hCancel = await api<{ hold: { id: string } }>(
      baseUrl,
      `/api/events/${g5EventId}/holds`,
      { method: 'POST', token: userB.token, body: { seats: 3 } }
    );
    assert.equal(hCancel.status, 201);
    const cancelHoldRes = await api(
      baseUrl,
      `/api/holds/${hCancel.body.hold.id}/cancel`,
      { method: 'POST', token: userB.token }
    );
    assert.equal(cancelHoldRes.status, 200);

    // 4) Hold 3 seats -> keep active
    const hActive = await api<{ hold: { id: string } }>(
      baseUrl,
      `/api/events/${g5EventId}/holds`,
      { method: 'POST', token: userB.token, body: { seats: 3 } }
    );
    assert.equal(hActive.status, 201);

    const recMid = await api<{
      capacity: number;
      active_holds: number;
      confirmed_bookings: number;
      available_seats: number;
      expired_holds: number;
      cancelled_holds: number;
      reconciled: boolean;
    }>(baseUrl, `/api/events/${g5EventId}/reconcile`, { token: organizer.token });
    assert.equal(recMid.status, 200);
    assert.equal(recMid.body.capacity, 12);
    assert.equal(recMid.body.active_holds, 3);
    assert.equal(recMid.body.confirmed_bookings, 4);
    assert.equal(recMid.body.available_seats, 5);
    assert.equal(recMid.body.expired_holds, 2);
    assert.equal(recMid.body.cancelled_holds, 3);
    assert.equal(recMid.body.reconciled, true);

    // 5) Cancel the 4-seat booking -> seats immediately return
    const cancelBookRes = await api(
      baseUrl,
      `/api/bookings/${bConfirm.body.booking.id}/cancel`,
      { method: 'POST', token: userA.token }
    );
    assert.equal(cancelBookRes.status, 200);

    const recFinal = await api<{
      capacity: number;
      active_holds: number;
      confirmed_bookings: number;
      available_seats: number;
      cancelled_bookings: number;
      reconciled: boolean;
    }>(baseUrl, `/api/events/${g5EventId}/reconcile`, { token: organizer.token });
    assert.equal(recFinal.status, 200);
    assert.equal(recFinal.body.active_holds, 3);
    assert.equal(recFinal.body.confirmed_bookings, 0);
    assert.equal(recFinal.body.available_seats, 9);
    assert.equal(recFinal.body.cancelled_bookings, 4);
    assert.equal(recFinal.body.reconciled, true);
    console.log('  PASS G5: Inventory reconciled exactly across all transitions.');

    console.log('\nAll 5 guarantees (G1-G5) PASSED.');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    // Clean up test events & users in dependency order (bookings -> events -> users)
    if (createdEventIds.length > 0) {
      await pool.query(`DELETE FROM bookings WHERE event_id = ANY($1::uuid[])`, [createdEventIds]);
      await pool.query(`DELETE FROM events WHERE id = ANY($1::uuid[])`, [createdEventIds]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
