import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, cancelBooking, cancelHold, confirmHold, getMyBookings } from '../api';
import { BookingItem, HoldItem } from '../types';

function formatCountdown(expiresAt: string, nowMs: number): { label: string; expired: boolean } {
  const diffMs = new Date(expiresAt).getTime() - nowMs;
  if (diffMs <= 0) {
    return { label: 'Expired (releasing)', expired: true };
  }
  const totalSec = Math.ceil(diffMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return {
    label: `${mins}:${secs.toString().padStart(2, '0')} left`,
    expired: false,
  };
}

export function MyBookingsView() {
  const [holds, setHolds] = useState<HoldItem[]>([]);
  const [bookings, setBookings] = useState<BookingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Persist a client-generated UUID Idempotency-Key per hold so double-clicks
  // or retries send the exact same key (G3).
  const idempotencyKeysRef = useRef<Map<string, string>>(new Map());
  const expiredRefreshRef = useRef<Set<string>>(new Set());

  function getOrCreateIdempotencyKey(holdId: string): string {
    let key = idempotencyKeysRef.current.get(holdId);
    if (!key) {
      key = crypto.randomUUID();
      idempotencyKeysRef.current.set(holdId, key);
    }
    return key;
  }

  const refresh = useCallback(async () => {
    try {
      const res = await getMyBookings();
      setHolds(res.holds);
      setBookings(res.bookings);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load your bookings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const newlyExpired = holds.filter(
      (h) =>
        h.status === 'ACTIVE' &&
        new Date(h.expires_at).getTime() <= nowMs &&
        !expiredRefreshRef.current.has(h.id)
    );
    if (newlyExpired.length > 0) {
      newlyExpired.forEach((h) => expiredRefreshRef.current.add(h.id));
      const t = setTimeout(() => {
        refresh();
      }, 300);
      return () => clearTimeout(t);
    }
  }, [holds, nowMs, refresh]);

  async function handleConfirm(holdId: string) {
    const key = getOrCreateIdempotencyKey(holdId);
    setBusyId(holdId);
    setError(null);
    setNotice(null);

    try {
      const res = await confirmHold(holdId, key);
      setNotice(
        `Confirmed booking ${res.booking.id.slice(0, 8)} (${res.booking.seats} seat(s)) with Idempotency-Key ${key.slice(0, 8)}...`
      );
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to confirm hold');
      await refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancelHold(holdId: string) {
    setBusyId(holdId);
    setError(null);
    setNotice(null);

    try {
      await cancelHold(holdId);
      setNotice('Hold cancelled and seats returned to inventory.');
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to cancel hold');
      await refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancelBooking(bookingId: string) {
    setBusyId(bookingId);
    setError(null);
    setNotice(null);

    try {
      await cancelBooking(bookingId);
      setNotice('Booking cancelled and seats returned to inventory.');
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to cancel booking');
      await refresh();
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return <div className="card">Loading your holds and bookings...</div>;
  }

  const activeHolds = holds.filter((h) => h.status === 'ACTIVE');
  const pastHolds = holds.filter((h) => h.status !== 'ACTIVE');

  return (
    <div>
      <div className="row-between" style={{ marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>My Bookings & Holds</h2>
        <button type="button" className="btn btn-ghost" onClick={refresh}>
          Refresh
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      <div className="card">
        <h3>Active Holds ({activeHolds.length})</h3>
        {activeHolds.length === 0 ? (
          <p className="muted">No active holds. Place a hold from "Browse Events".</p>
        ) : (
          activeHolds.map((hold) => {
            const countdown = formatCountdown(hold.expires_at, nowMs);
            const idemKey = getOrCreateIdempotencyKey(hold.id);
            return (
              <div
                key={hold.id}
                style={{
                  borderTop: '1px solid var(--border)',
                  paddingTop: 12,
                  marginTop: 12,
                }}
              >
                <div className="row-between">
                  <div>
                    <strong>{hold.event_name}</strong> — {hold.seats} seat(s)
                    <div className="muted">
                      {hold.event_venue ? `${hold.event_venue} • ` : ''}
                      {new Date(hold.event_date).toLocaleString()}
                    </div>
                  </div>
                  <span className={`pill ${countdown.expired ? 'pill-expired' : 'pill-active'}`}>
                    {countdown.label}
                  </span>
                </div>

                <div className="mono" style={{ marginTop: 6 }}>
                  Hold ID: {hold.id} • Idempotency-Key: {idemKey}
                </div>

                <div className="actions-row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busyId === hold.id || countdown.expired}
                    onClick={() => handleConfirm(hold.id)}
                  >
                    {busyId === hold.id ? 'Confirming...' : 'Confirm Booking'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={busyId === hold.id}
                    onClick={() => handleCancelHold(hold.id)}
                  >
                    Cancel Hold
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="card">
        <h3>Bookings ({bookings.length})</h3>
        {bookings.length === 0 ? (
          <p className="muted">No bookings yet.</p>
        ) : (
          bookings.map((booking) => (
            <div
              key={booking.id}
              style={{
                borderTop: '1px solid var(--border)',
                paddingTop: 12,
                marginTop: 12,
              }}
            >
              <div className="row-between">
                <div>
                  <strong>{booking.event_name}</strong> — {booking.seats} seat(s)
                  <div className="muted">
                    {booking.event_venue ? `${booking.event_venue} • ` : ''}
                    Booked {new Date(booking.created_at).toLocaleString()}
                  </div>
                </div>
                <span
                  className={`pill ${
                    booking.status === 'CONFIRMED' ? 'pill-confirmed' : 'pill-cancelled'
                  }`}
                >
                  {booking.status}
                </span>
              </div>
              <div className="mono" style={{ marginTop: 6 }}>
                Booking ID: {booking.id} • From Hold: {booking.hold_id}
              </div>
              {booking.status === 'CONFIRMED' && (
                <div className="actions-row">
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={busyId === booking.id}
                    onClick={() => handleCancelBooking(booking.id)}
                  >
                    {busyId === booking.id ? 'Cancelling...' : 'Cancel Booking'}
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {pastHolds.length > 0 && (
        <div className="card">
          <h3>Hold History ({pastHolds.length})</h3>
          {pastHolds.map((hold) => (
            <div
              key={hold.id}
              className="row-between"
              style={{
                borderTop: '1px solid var(--border)',
                paddingTop: 10,
                marginTop: 10,
              }}
            >
              <div>
                <strong>{hold.event_name}</strong> ({hold.seats} seat(s))
                <div className="mono">{hold.id}</div>
              </div>
              <span
                className={`pill ${
                  hold.status === 'CONFIRMED' ? 'pill-confirmed' : 'pill-expired'
                }`}
              >
                {hold.status}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
