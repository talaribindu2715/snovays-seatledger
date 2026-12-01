# SeatLedger — Limited-Capacity Event Booking System

A full-stack event seat-booking application built with **Node.js, TypeScript, Express, PostgreSQL (`pg`), and React + Vite**, designed to enforce zero overselling, automatic hold expiration, idempotent confirmation, strict ownership, and exact inventory reconciliation at the database layer.

## Architecture & Guarantees (G1–G5)

- **G1 — Zero Overselling (`FOR UPDATE` Row Locks):**
  `POST /api/events/:id/holds` runs in a PostgreSQL transaction that locks the event row (`SELECT ... FROM events WHERE id = $1 FOR UPDATE`), lazily expires stale holds, sums `active_holds + confirmed_bookings`, and rejects with `409 Conflict` if `committed + requested > capacity`.
- **G2 — Automatic Hold Expiration:**
  Holds default to `HOLD_TTL_SECONDS=120`. Expired holds are transitioned to `EXPIRED` both **lazily** inside every read/write transaction (`expires_at <= NOW()`) and **proactively** via a background sweeper interval (`SWEEP_INTERVAL_MS=15000`).
- **G3 — Idempotent Hold Confirmation:**
  `POST /api/holds/:holdId/confirm` requires an `Idempotency-Key` header (or `idempotencyKey` body field). Responses are persisted in `idempotency_keys` with `UNIQUE (user_id, idempotency_key)`, and `bookings.hold_id` has a `UNIQUE` constraint. Concurrent duplicate requests serialize on the canonical `events -> holds` locks, re-check `idempotency_keys`, and return the exact stored response without creating duplicate bookings.
- **G4 — Strict Server-Side Ownership:**
  Confirming a hold, cancelling a hold, or cancelling a booking checks `resource.user_id === req.user.id` inside the transaction and returns `403 Forbidden` on mismatch.
- **G5 — Exact Book Reconciliation:**
  `GET /api/events/:id/reconcile` verifies `available_seats = capacity - active_holds - confirmed_bookings` inside a locked transaction.

## Project Structure

```text
sql/schema.sql                  PostgreSQL schema, constraints, and partial indexes
server/
  config.ts                     Typed environment configuration
  db/pool.ts                    pg.Pool + withTransaction + migration helper
  db/errors.ts                  AppError and UUID validation helpers
  middleware/auth.ts            JWT auth (HTTP-only cookie + Bearer token)
  services/authService.ts       Signup/login with bcrypt
  services/eventInventory.ts    Canonical event row lock, lazy expiry, inventory sum
  services/eventService.ts      Create/list/get/reconcile events
  services/bookingService.ts    Place hold, confirm hold, cancel hold/booking, sweeper
  routes/                       Express route handlers
  scripts/migrate.ts            Applies sql/schema.sql
client/                         React + Vite SPA
tests/guarantees.test.ts        Concurrent HTTP integration suite for G1-G5
```

## Local Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env` and set your PostgreSQL `DATABASE_URL` and `JWT_SECRET`:
   ```bash
   cp .env.example .env
   ```

3. **Apply the database schema:**
   ```bash
   npm run db:migrate
   ```

4. **Run in development (API on `:3000`, Vite UI on `:5173`):**
   ```bash
   npm run dev
   ```

## Running the Guarantee & Concurrency Tests

Ensure `DATABASE_URL` points to a running PostgreSQL instance (e.g. local Postgres or a test database), then run:

```bash
npm test
```

The test script (`tests/guarantees.test.ts`) boots the Express app with `HOLD_TTL_SECONDS=2` and runs real concurrent `fetch` (`Promise.all`) requests verifying G1 through G5.

## Production Build & Deployment

The Express server automatically serves `client/dist` when present, allowing single-service deployment (e.g., Render, Railway, Fly.io) alongside a managed PostgreSQL database:

```bash
npm run build
npm run db:migrate
npm start
```

Set `DATABASE_URL`, `JWT_SECRET`, `NODE_ENV=production`, `HOLD_TTL_SECONDS=120`, and `PORT` in your hosting provider's environment settings.
