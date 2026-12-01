import React, { useEffect, useRef, useState } from 'react';
import { ApiError, confirmHold, listEvents, placeHold, reconcileEvent } from '../api';
import { EventItem, HoldItem, ReconciliationReport } from '../types';

interface EventsViewProps {
  initialNotice?: string | null;
  onDismissNotice?: () => void;
  onHoldChanged: () => void;
  onOpenBookings: () => void;
}

function getAvailabilityBadge(ev: EventItem): {
  label: string;
  pillClass: string;
  barClass: string;
} {
  if (ev.available_seats <= 0) {
    return {
      label: 'Sold Out',
      pillClass: 'pill-cancelled',
      barClass: 'progress-fill-soldout',
    };
  }
  const ratio = ev.available_seats / Math.max(1, ev.capacity);
  if (ev.available_seats <= 3 || ratio <= 0.25) {
    return {
      label: 'Filling Fast',
      pillClass: 'pill-fast',
      barClass: 'progress-fill-fast',
    };
  }
  return {
    label: 'Seats Available',
    pillClass: 'pill-confirmed',
    barClass: 'progress-fill-ok',
  };
}

export function EventsView({
  initialNotice,
  onDismissNotice,
  onHoldChanged,
  onOpenBookings,
}: EventsViewProps) {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(initialNotice ?? null);
  const [recentHold, setRecentHold] = useState<{ hold: HoldItem; eventName: string } | null>(null);
  const [seatCounts, setSeatCounts] = useState<Record<string, number>>({});
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [confirmingRecent, setConfirmingRecent] = useState(false);
  const [reconcileReports, setReconcileReports] = useState<Record<string, ReconciliationReport>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const quickConfirmKeyRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    if (initialNotice) {
      setNotice(initialNotice);
    }
  }, [initialNotice]);

  async function refresh() {
    try {
      const res = await listEvents();
      setEvents(res.events);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load events');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!recentHold) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [recentHold]);

  async function handleHold(ev: EventItem) {
    const seats = seatCounts[ev.id] ?? 1;
    setBusyEventId(ev.id);
    setError(null);
    setNotice(null);
    onDismissNotice?.();

    try {
      const res = await placeHold(ev.id, seats);
      quickConfirmKeyRef.current.set(res.hold.id, crypto.randomUUID());
      setRecentHold({ hold: res.hold, eventName: ev.name });
      await refresh();
      onHoldChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to place hold');
      await refresh();
    } finally {
      setBusyEventId(null);
    }
  }

  async function handleQuickConfirm() {
    if (!recentHold) return;
    const holdId = recentHold.hold.id;
    let key = quickConfirmKeyRef.current.get(holdId);
    if (!key) {
      key = crypto.randomUUID();
      quickConfirmKeyRef.current.set(holdId, key);
    }

    setConfirmingRecent(true);
    setError(null);
    try {
      const res = await confirmHold(holdId, key);
      setNotice(
        `Booking confirmed (${res.booking.seats} seat(s) for ${recentHold.eventName}) • Booking ID ${res.booking.id.slice(0, 8)}`
      );
      setRecentHold(null);
      await refresh();
      onHoldChanged();
    } catch (err) {
      if (err instanceof ApiError && (err.status === 410 || err.status === 409)) {
        setRecentHold(null);
      }
      setError(err instanceof ApiError ? err.message : 'Failed to confirm hold');
      await refresh();
    } finally {
      setConfirmingRecent(false);
    }
  }

  async function handleReconcile(eventId: string) {
    setError(null);
    try {
      const report = await reconcileEvent(eventId);
      setReconcileReports((prev) => ({ ...prev, [eventId]: report }));
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to reconcile event');
    }
  }

  if (loading) {
    return <div className="card">Loading live events and seat inventory...</div>;
  }

  const totalAvailable = events.reduce((sum, e) => sum + e.available_seats, 0);
  const totalHeld = events.reduce((sum, e) => sum + e.active_holds, 0);
  const totalConfirmed = events.reduce((sum, e) => sum + e.confirmed_bookings, 0);

  const recentRemainingSec = recentHold
    ? Math.max(0, Math.ceil((new Date(recentHold.hold.expires_at).getTime() - nowMs) / 1000))
    : 0;

  return (
    <div>
      <section className="hero-banner">
        <div className="row-between">
          <div>
            <h2>Book Live Seats Instantly</h2>
            <p className="hero-subtitle">
              Real-time seat inventory protected by PostgreSQL row locks and automatic hold expiration.
            </p>
          </div>
          <button type="button" className="btn btn-on-brand" onClick={refresh}>
            Refresh Inventory
          </button>
        </div>

        <div className="stats-strip">
          <div className="stat-tile">
            <span className="stat-tile-val">{events.length}</span>
            <span className="stat-tile-lbl">Live Events</span>
          </div>
          <div className="stat-tile">
            <span className="stat-tile-val">{totalAvailable}</span>
            <span className="stat-tile-lbl">Seats Available</span>
          </div>
          <div className="stat-tile">
            <span className="stat-tile-val">{totalHeld}</span>
            <span className="stat-tile-lbl">Active Holds</span>
          </div>
          <div className="stat-tile">
            <span className="stat-tile-val">{totalConfirmed}</span>
            <span className="stat-tile-lbl">Confirmed Seats</span>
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
          <div className="actions-row" style={{ marginTop: 0 }}>
            <button type="button" className="btn btn-ghost" onClick={onOpenBookings}>
              View My Bookings
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setNotice(null);
                onDismissNotice?.();
              }}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {recentHold && (
        <div className="alert alert-hold">
          <div>
            <strong>
              Hold Placed: {recentHold.hold.seats} seat(s) for {recentHold.eventName}
            </strong>{' '}
            <span className="pill pill-active" style={{ marginLeft: 6 }}>
              {recentRemainingSec > 0 ? `${recentRemainingSec}s left` : 'Expired'}
            </span>
            <div className="muted" style={{ fontSize: '0.82rem', marginTop: 3 }}>
              Confirm now with idempotency protection or manage it in My Bookings &amp; Holds.
            </div>
          </div>
          <div className="actions-row" style={{ marginTop: 0 }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={confirmingRecent || recentRemainingSec <= 0}
              onClick={handleQuickConfirm}
            >
              {confirmingRecent ? 'Confirming...' : 'Confirm Now'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={onOpenBookings}>
              Manage in My Bookings
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setRecentHold(null)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      {events.length === 0 ? (
        <div className="card">No events yet. Switch to &quot;Create Event&quot; to publish the first one.</div>
      ) : (
        <div className="grid">
          {events.map((ev) => {
            const seatsToHold = seatCounts[ev.id] ?? 1;
            const report = reconcileReports[ev.id];
            const badge = getAvailabilityBadge(ev);
            const availablePct = Math.max(
              0,
              Math.min(100, Math.round((ev.available_seats / Math.max(1, ev.capacity)) * 100))
            );

            return (
              <article key={ev.id} className="card event-card">
                <div>
                  <div className="row-between">
                    <h3 style={{ marginBottom: 0 }}>{ev.name}</h3>
                    <span className={`pill ${badge.pillClass}`}>{badge.label}</span>
                  </div>

                  <div className="meta-pills">
                    {ev.venue && <span className="meta-pill">Venue: {ev.venue}</span>}
                    <span className="meta-pill">
                      {new Date(ev.event_date).toLocaleString()}
                    </span>
                    <span className="meta-pill">By {ev.organizer_name}</span>
                  </div>

                  {ev.description && (
                    <p className="muted" style={{ margin: '10px 0 0', color: 'var(--text)' }}>
                      {ev.description}
                    </p>
                  )}

                  <div className="progress-wrap">
                    <div className="progress-header">
                      <span>
                        {ev.available_seats} / {ev.capacity} seats left
                      </span>
                      <span className="muted">{availablePct}% open</span>
                    </div>
                    <div className="progress-track">
                      <div
                        className={`progress-fill ${badge.barClass}`}
                        style={{ width: `${availablePct}%` }}
                      />
                    </div>
                  </div>

                  <div className="metrics-row">
                    <div>
                      <span className="metric-val">{ev.capacity}</span>
                      <span className="metric-lbl">Capacity</span>
                    </div>
                    <div>
                      <span className="metric-val">{ev.available_seats}</span>
                      <span className="metric-lbl">Available</span>
                    </div>
                    <div>
                      <span className="metric-val">{ev.active_holds}</span>
                      <span className="metric-lbl">Held</span>
                    </div>
                    <div>
                      <span className="metric-val">{ev.confirmed_bookings}</span>
                      <span className="metric-lbl">Booked</span>
                    </div>
                  </div>
                </div>

                <div>
                  <div className="hold-form">
                    <div className="stepper">
                      <button
                        type="button"
                        className="stepper-btn"
                        aria-label={`Decrease seats for ${ev.name}`}
                        disabled={seatsToHold <= 1 || ev.available_seats < 1}
                        onClick={() =>
                          setSeatCounts((prev) => ({
                            ...prev,
                            [ev.id]: Math.max(1, (prev[ev.id] ?? 1) - 1),
                          }))
                        }
                      >
                        -
                      </button>
                      <input
                        type="number"
                        min={1}
                        max={Math.max(1, ev.capacity)}
                        value={seatsToHold}
                        onChange={(e) =>
                          setSeatCounts((prev) => ({
                            ...prev,
                            [ev.id]: Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                          }))
                        }
                        aria-label={`Seats to hold for ${ev.name}`}
                      />
                      <button
                        type="button"
                        className="stepper-btn"
                        aria-label={`Increase seats for ${ev.name}`}
                        disabled={seatsToHold >= ev.available_seats || ev.available_seats < 1}
                        onClick={() =>
                          setSeatCounts((prev) => ({
                            ...prev,
                            [ev.id]: Math.min(
                              Math.max(1, ev.available_seats),
                              (prev[ev.id] ?? 1) + 1
                            ),
                          }))
                        }
                      >
                        +
                      </button>
                    </div>

                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ flex: 1 }}
                      disabled={busyEventId === ev.id || ev.available_seats < 1}
                      onClick={() => handleHold(ev)}
                    >
                      {busyEventId === ev.id
                        ? 'Holding...'
                        : ev.available_seats < 1
                        ? 'Sold Out'
                        : `Hold ${seatsToHold} Seat${seatsToHold > 1 ? 's' : ''}`}
                    </button>

                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => handleReconcile(ev.id)}
                    >
                      Reconcile
                    </button>
                  </div>

                  {report && (
                    <div className="reconcile-box">
                      <div>
                        <strong>
                          Ledger Check: {report.reconciled ? 'EXACT MATCH' : 'MISMATCH'}
                        </strong>
                      </div>
                      <div className="mono">
                        {report.capacity} cap - {report.active_holds} holds -{' '}
                        {report.confirmed_bookings} confirmed = {report.available_seats} available
                      </div>
                      <div className="muted" style={{ fontSize: '0.78rem' }}>
                        Expired holds: {report.expired_holds} • Cancelled holds:{' '}
                        {report.cancelled_holds} • Cancelled bookings: {report.cancelled_bookings}
                      </div>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
