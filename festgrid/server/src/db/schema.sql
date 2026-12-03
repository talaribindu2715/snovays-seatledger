-- FestGrid PostgreSQL Schema (isolated via DB_SCHEMA=festgrid by default)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Users
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'ATTENDEE'
    CHECK (role IN ('ATTENDEE', 'ORGANIZER', 'ADMIN')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_fg_users_email_lower CHECK (email = LOWER(email))
);

CREATE INDEX IF NOT EXISTS idx_fg_users_role ON users (role);

-- 2. Events
CREATE TABLE IF NOT EXISTS events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL
    CHECK (category IN ('Tech', 'Cultural', 'Workshop', 'Sports')),
  venue TEXT NOT NULL,
  event_date TIMESTAMPTZ NOT NULL,
  total_capacity INTEGER NOT NULL CHECK (total_capacity > 0),
  available_capacity INTEGER NOT NULL CHECK (available_capacity >= 0),
  max_per_user INTEGER NOT NULL CHECK (max_per_user >= 1),
  pass_label TEXT NOT NULL DEFAULT 'General Pass',
  status TEXT NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'PUBLISHED', 'CANCELLED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_fg_events_capacity_bounds CHECK (available_capacity <= total_capacity)
);

CREATE INDEX IF NOT EXISTS idx_fg_events_status_date ON events (status, event_date ASC);
CREATE INDEX IF NOT EXISTS idx_fg_events_category ON events (category);
CREATE INDEX IF NOT EXISTS idx_fg_events_organizer ON events (organizer_id, created_at DESC);

-- 3. Bookings
CREATE TABLE IF NOT EXISTS bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  pass_code TEXT NOT NULL UNIQUE,
  quantity INTEGER NOT NULL CHECK (quantity >= 1),
  status TEXT NOT NULL DEFAULT 'CONFIRMED'
    CHECK (status IN ('CONFIRMED', 'CANCELLED', 'TRANSFERRED', 'CHECKED_IN')),
  checked_in_at TIMESTAMPTZ NULL,
  checked_in_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fg_bookings_event ON bookings (event_id, status);
CREATE INDEX IF NOT EXISTS idx_fg_bookings_user ON bookings (user_id, created_at DESC);

-- 4. Pass Transfers
CREATE TABLE IF NOT EXISTS pass_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  from_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user_email TEXT NOT NULL,
  to_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  reviewed_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_fg_transfers_email_lower CHECK (to_user_email = LOWER(to_user_email))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_fg_transfers_pending_booking
  ON pass_transfers (booking_id)
  WHERE status = 'PENDING';

CREATE INDEX IF NOT EXISTS idx_fg_transfers_status ON pass_transfers (status, created_at DESC);

-- 5. Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fg_audit_created ON audit_logs (created_at DESC);
