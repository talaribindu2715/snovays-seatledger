import React, { useEffect, useState } from 'react';
import { ApiError, listEvents, placeHold, reconcileEvent } from '../api';
import { EventItem, ReconciliationReport } from '../types';

interface EventsViewProps {
  onHoldPlaced: () => void;
}

export function EventsView({ onHoldPlaced }: EventsViewProps) {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [seatCounts, setSeatCounts] = useState<Record<string, number>>({});
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [reconcileReports, setReconcileReports] = useState<Record<string, ReconciliationReport>>({});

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

  async function handleHold(eventId: string) {
    const seats = seatCounts[eventId] ?? 1;
    setBusyEventId(eventId);
    setError(null);
    setNotice(null);

    try {
      const res = await placeHold(eventId, seats);
      setNotice(
        `Held ${res.hold.seats} seat(s)! Confirm before ${new Date(
          res.hold.expires_at
        ).toLocaleTimeString()} in "My Bookings & Holds".`
      );
      await refresh();
      onHoldPlaced();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to place hold');
      await refresh();
    } finally {
      setBusyEventId(null);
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
    return <div className="card">Loading live events...</div>;
  }

  return (
    <div>
      <div className="row-between" style={{ marginBottom: 16 }}>
        <div>
          <h2 style={{ marginBottom: 4 }}>Live Events</h2>
          <div className="muted">
            Availability refreshes every 5 seconds and expires stale holds automatically.
          </div>
        </div>
        <button type="button" className="btn btn-ghost" onClick={refresh}>
          Refresh Now
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      {events.length === 0 ? (
        <div className="card">No events yet. Switch to "Create Event" to publish the first one.</div>
      ) : (
        <div className="grid">
          {events.map((ev) => {
            const seatsToHold = seatCounts[ev.id] ?? 1;
            const report = reconcileReports[ev.id];
            return (
              <div key={ev.id} className="card" style={{ marginBottom: 0 }}>
                <div className="row-between">
                  <h3 style={{ marginBottom: 4 }}>{ev.name}</h3>
                  <span
                    className={`pill ${
                      ev.available_seats > 0 ? 'pill-confirmed' : 'pill-cancelled'
                    }`}
                  >
                    {ev.available_seats > 0 ? `${ev.available_seats} left` : 'Sold Out'}
                  </span>
                </div>

                <div className="muted">
                  {ev.venue ? `${ev.venue} • ` : ''}
                  {new Date(ev.event_date).toLocaleString()}
                </div>
                <div className="muted" style={{ fontSize: '0.8rem', marginTop: 2 }}>
                  Organiser: {ev.organizer_name}
                </div>
                {ev.description && (
                  <p style={{ fontSize: '0.9rem', margin: '10px 0 0' }}>{ev.description}</p>
                )}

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

                <div className="hold-form">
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
                    className="btn btn-primary"
                    disabled={busyEventId === ev.id || ev.available_seats < 1}
                    onClick={() => handleHold(ev.id)}
                  >
                    {busyEventId === ev.id ? 'Holding...' : 'Place Hold'}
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
                      <strong>Reconciled: {report.reconciled ? 'EXACT MATCH' : 'MISMATCH'}</strong>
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
            );
          })}
        </div>
      )}
    </div>
  );
}
