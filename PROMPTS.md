# Engineering & AI Review Log (`PROMPTS.md`)

Use this log as you build, test, and refine SeatLedger to document where AI-generated code had subtle flaws or needed correction.

## Architectural & Concurrency Decisions Checked During Build

1. **Deadlock Prevention via Canonical Lock Ordering**
   - *Risk:* If `placeHold` locks `events` then `holds`, while `confirmHold` or `cancelHold` locked `holds` first and then `events`, concurrent requests on the same event could deadlock.
   - *Fix:* `confirmHold` and `cancelHold` read the immutable `event_id` from `holds` without locking, then always acquire `SELECT ... FROM events WHERE id = $1 FOR UPDATE` **before** `SELECT ... FROM holds WHERE id = $1 FOR UPDATE`.

2. **Concurrent Duplicate Confirm Retries (`Idempotency-Key` Race)**
   - *Risk:* Checking `idempotency_keys` only once before locking allows 5 simultaneous retries to all see "not found" and race on `holds`.
   - *Fix:* `confirmHold` re-queries `idempotency_keys` **after** acquiring the `events` and `holds` `FOR UPDATE` row locks, and additionally relies on `UNIQUE (user_id, idempotency_key)` + `UNIQUE (hold_id)` on `bookings`.

3. **Persisting Lazy Expiration on Expired Confirm/Cancel Attempts**
   - *Risk:* Throwing an error inside `withTransaction` when encountering an expired `ACTIVE` hold would trigger `ROLLBACK`, reverting the lazy `UPDATE holds SET status = 'EXPIRED'` and leaving stale `ACTIVE` rows until the next sweeper tick.
   - *Fix:* When `confirmHold` or `cancelHold` detects an expired `ACTIVE` hold, it updates the hold to `'EXPIRED'`, commits the transaction, and returns `410 Gone`.

4. **Frontend `Idempotency-Key` Persistence Across Retries**
   - *Risk:* Generating a fresh `crypto.randomUUID()` inside the click handler on every button press defeats idempotency if the user retries after a network timeout.
   - *Fix:* `MyBookingsView` stores one generated UUID per `holdId` in a `Map` ref so retries for the same hold reuse the same `Idempotency-Key`.

## Notes From Testing & Manual Review

1. **Cloud PostgreSQL SSL & Proxy Cookie Handling**
   - *Issue:* `npm run db:migrate` failed against Render PostgreSQL with `Connection terminated unexpectedly` because `pg.Pool` had no `ssl` configuration for non-local hosts. Additionally, behind Render/Railway HTTPS reverse proxies, Express needs `trust proxy` enabled for `secure: true` HTTP-only cookies in production.
   - *Fix:* Updated `createPool` in `server/db/pool.ts` to enable `ssl: { rejectUnauthorized: false }` for non-localhost/non-`sslmode=disable` connections, and added `app.set('trust proxy', 1)` in `server/app.ts`.

2. **Test Isolation & Cleanup in `tests/guarantees.test.ts`**
   - *Issue:* Running `npm test` against a shared PostgreSQL instance created test events and users (`G1 Rush Concert`, etc.) without cleaning them up afterward, polluting the live UI event list.
   - *Fix:* Tracked `createdEventIds` and `createdUserIds` in `tests/guarantees.test.ts` and deleted them in dependency order inside the `finally` block.

3. **Native `bcrypt` Build Failure on Node 24 / Windows**
   - *Issue:* `npm install` failed compiling native `bcrypt` via `node-gyp` due to missing Python/C++ build tools.
   - *Fix:* Replaced `bcrypt` with pure-JS `bcryptjs` (`@types/bcryptjs`) in `package.json` and `server/services/authService.ts`.

4. **Express v5 Route Parameter Type Narrowing**
   - *Issue:* `@types/express@5` types `req.params.*` as `string | string[]`, causing `tsc` errors in `eventRoutes.ts` and `bookingRoutes.ts`.
   - *Fix:* Normalized path params with `String(req.params.*)` before passing to service functions.

5. **Render Build TypeScript 6 & `NODE_ENV=production` Dependency Failures**
   - *Issue:* Render builds failed with `TS5108: Option 'moduleResolution=node10' has been removed` plus missing `@types/*` (`TS7016`, `TS2591`, `TS7006`, `TS2339`) because `NODE_ENV=production` skipped `devDependencies` and `tsconfig.json` used `moduleResolution: "node"`.
   - *Fix:* Updated `tsconfig.json` to `"module": "NodeNext"`, `"moduleResolution": "NodeNext"`, `"lib": ["ES2022"]`, `"types": ["node"]`, typed `sweeperTimer: NodeJS.Timeout` in `server/index.ts`, and moved `@types/*`, `typescript`, `tsx`, `vite`, and `@vitejs/plugin-react` into `dependencies` in `package.json`.

6. **Duplicated JSX Blocks After Interrupted Client Edit**
   - *Issue:* An interrupted write/restart left duplicated JSX blocks in `CreateEventForm.tsx`, `EventsView.tsx`, and `MyBookingsView.tsx` (`TS17008`/`TS17002`/`TS1381`).
   - *Fix:* Replaced all three component files cleanly and verified `tsc --noEmit`, `npm run build`, and `npm test` all exit `0`.


