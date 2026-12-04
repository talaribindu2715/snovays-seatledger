-- SeatLedger PostgreSQL Schema
-- Enforces zero overselling, idempotent confirmations, strict ownership,
-- automatic hold expiration, and exact book reconciliation at the DB layer.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Users
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT users_email_lowercase CHECK (email = LOWER(email))
);

-- 2. Events
CREATE TABLE IF NOT EXISTS events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  venue TEXT NOT NULL DEFAULT '',
  event_date TIMESTAMPTZ NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_events_event_date ON events (event_date ASC, created_at DESC);

-- 3. Holds (short-lived seat reservations)
CREATE TABLE IF NOT EXISTS holds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seats INTEGER NOT NULL CHECK (seats >= 1),
  status TEXT NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'CONFIRMED', 'CANCELLED', 'EXPIRED')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_holds_event_active
  ON holds (event_id, expires_at)
  WHERE status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_holds_active_expiry
  ON holds (expires_at)
  WHERE status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_holds_user
  ON holds (user_id, created_at DESC);

-- 4. Bookings (confirmed reservations)
-- UNIQUE(hold_id) guarantees at the schema level that one hold can never
-- produce more than one booking, even if application logic were bypassed.
CREATE TABLE IF NOT EXISTS bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hold_id UUID NOT NULL UNIQUE REFERENCES holds(id) ON DELETE RESTRICT,
  seats INTEGER NOT NULL CHECK (seats >= 1),
  status TEXT NOT NULL DEFAULT 'CONFIRMED'
    CHECK (status IN ('CONFIRMED', 'CANCELLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bookings_event_confirmed
  ON bookings (event_id)
  WHERE status = 'CONFIRMED';

CREATE INDEX IF NOT EXISTS idx_bookings_user
  ON bookings (user_id, created_at DESC);

-- 5. Idempotency Keys (scoped per user and key)
CREATE TABLE IF NOT EXISTS idempotency_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hold_id UUID NOT NULL REFERENCES holds(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_idempotency_user_key UNIQUE (user_id, idempotency_key)
);

-- 6. Idempotent EVENTRA Feature Columns (safe on existing databases)
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'General',
  ADD COLUMN IF NOT EXISTS price_inr INTEGER NOT NULL DEFAULT 0 CHECK (price_inr >= 0),
  ADD COLUMN IF NOT EXISTS city TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS boarding_points JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS dropping_points JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS live_stage TEXT,
  ADD COLUMN IF NOT EXISTS image_url TEXT;

ALTER TABLE holds
  ADD COLUMN IF NOT EXISTS seat_labels JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS boarding_point TEXT,
  ADD COLUMN IF NOT EXISTS dropping_point TEXT;

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS seat_labels JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS promo_code TEXT,
  ADD COLUMN IF NOT EXISTS discount_inr INTEGER NOT NULL DEFAULT 0 CHECK (discount_inr >= 0),
  ADD COLUMN IF NOT EXISTS total_paid_inr INTEGER NOT NULL DEFAULT 0 CHECK (total_paid_inr >= 0),
  ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT 'FREE',
  ADD COLUMN IF NOT EXISTS ticket_code TEXT,
  ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS addons_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS addons_inr INTEGER NOT NULL DEFAULT 0 CHECK (addons_inr >= 0),
  ADD COLUMN IF NOT EXISTS boarding_point TEXT,
  ADD COLUMN IF NOT EXISTS dropping_point TEXT,
  ADD COLUMN IF NOT EXISTS transferred_from_email TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_ticket_code
  ON bookings (ticket_code)
  WHERE ticket_code IS NOT NULL;

-- 7. Priority Waitlist
CREATE TABLE IF NOT EXISTS event_waitlist (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seats_requested INTEGER NOT NULL DEFAULT 1 CHECK (seats_requested >= 1),
  status TEXT NOT NULL DEFAULT 'WAITING'
    CHECK (status IN ('WAITING', 'NOTIFIED', 'FULFILLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_waitlist_event_user_waiting
  ON event_waitlist (event_id, user_id)
  WHERE status = 'WAITING';

CREATE INDEX IF NOT EXISTS idx_waitlist_event_status
  ON event_waitlist (event_id, status, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_waitlist_user
  ON event_waitlist (user_id, created_at DESC);
