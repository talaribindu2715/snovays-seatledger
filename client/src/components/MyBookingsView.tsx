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
        `Confirmed booking ${res.booking.id.slice(0, 8)} (${res.booking.seats} seat(s)) • Idempotency-Key ${key.slice(0, 8)}...`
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
      setNotice('Hold cancelled and seats returned to live inventory.');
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
      setNotice('Booking cancelled and seats returned to live inventory.');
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
  const confirmedCount = bookings.filter((b) => b.status === 'CONFIRMED').length;

  return (
    <div>
      <section className="hero-banner">
        <div className="row-between">
          <div>
            <h2>My Bookings &amp; Seat Holds</h2>
            <p className="hero-subtitle">
              Confirm active holds before the countdown reaches zero. Retries share the same Idempotency-Key.
            </p>
          </div>
          <button type="button" className="btn btn-on-brand" onClick={refresh}>
            Refresh Status
          </button>
        </div>

        <div className="stats-strip">
          <div className="stat-tile">
            <span className="stat-tile-val">{activeHolds.length}</span>
            <span className="stat-tile-lbl">Active Holds</span>
          </div>
          <div className="stat-tile">
            <span className="stat-tile-val">{confirmedCount}</span>
            <span className="stat-tile-lbl">Confirmed Bookings</span>
          </div>
          <div className="stat-tile">
            <span className="stat-tile-val">{pastHolds.length}</span>
            <span className="stat-tile-lbl">Past Holds</span>
          </div>
        </div>
      </section>

      {error && (
        <div className="alert alert-error">
          <span>{error}</span>
          <button type="button" className="btn btn-ghost" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}
      {notice && (
        <div className="alert alert-success">
          <span>{notice}</span>
          <button type="button" className="btn btn-ghost" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="card">
        <div className="row-between">
          <h3 style={{ marginBottom: 0 }}>Active Holds ({activeHolds.length})</h3>
          <span className="pill pill-active">Active Hold</span>
        </div>

        {activeHolds.length === 0 ? (
          <p className="muted" style={{ marginTop: 12, marginBottom: 0 }}>
            No active holds right now. Place a hold from &quot;Browse Events&quot;.
          </p>
        ) : (
          activeHolds.map((hold) => {
            const countdown = formatCountdown(hold.expires_at, nowMs);
            const idemKey = getOrCreateIdempotencyKey(hold.id);
            return (
              <div key={hold.id} className="item-block">
                <div className="row-between">
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong>{hold.event_name}</strong>
                      <span className="pill pill-active">Active Hold</span>
                      <span className="meta-pill">{hold.seats} seat(s)</span>
                    </div>
                    <div className="meta-pills">
                      {hold.event_venue && <span className="meta-pill">Venue: {hold.event_venue}</span>}
                      <span className="meta-pill">
                        {new Date(hold.event_date).toLocaleString()}
                      </span>
                    </div>
                  </div>
                  <span className={`pill ${countdown.expired ? 'pill-expired' : 'pill-fast'}`}>
                    {countdown.label}
                  </span>
                </div>

                <div className="mono" style={{ marginTop: 8 }}>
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
        <div className="row-between">
          <h3 style={{ marginBottom: 0 }}>Bookings ({bookings.length})</h3>
          <span className="pill pill-confirmed">Confirmed</span>
        </div>

        {bookings.length === 0 ? (
          <p className="muted" style={{ marginTop: 12, marginBottom: 0 }}>
            No bookings yet.
          </p>
        ) : (
          bookings.map((booking) => (
            <div key={booking.id} className="item-block">
              <div className="row-between">
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{booking.event_name}</strong>
                    <span className="meta-pill">{booking.seats} seat(s)</span>
                  </div>
                  <div className="meta-pills">
                    {booking.event_venue && (
                      <span className="meta-pill">Venue: {booking.event_venue}</span>
                    )}
                    <span className="meta-pill">
                      Booked {new Date(booking.created_at).toLocaleString()}
                    </span>
                  </div>
                </div>
                <span
                  className={`pill ${
                    booking.status === 'CONFIRMED' ? 'pill-confirmed' : 'pill-cancelled'
                  }`}
                >
                  {booking.status === 'CONFIRMED' ? 'Confirmed' : 'Cancelled'}
                </span>
              </div>
              <div className="mono" style={{ marginTop: 8 }}>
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
          <h3 style={{ marginBottom: 0 }}>Hold History ({pastHolds.length})</h3>
          {pastHolds.map((hold) => (
            <div key={hold.id} className="item-block row-between">
              <div>
                <strong>{hold.event_name}</strong>{' '}
                <span className="muted">({hold.seats} seat(s))</span>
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
