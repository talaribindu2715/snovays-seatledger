import React, { useCallback, useEffect, useState } from 'react';
import {
  ApiError,
  downloadAttendeesCsv,
  getOrganizerAnalytics,
  listEvents,
  runEventStressTest,
} from '../api';
import { EventItem, OrganizerAnalyticsSummary, StressTestReport } from '../types';
import {
  CalendarIcon,
  ShieldCheckIcon,
  TicketIcon,
  UsersIcon,
} from './Icons';

interface AnalyticsViewProps {
  onOpenCreate: () => void;
}

export function AnalyticsView({ onOpenCreate }: AnalyticsViewProps) {
  const [analytics, setAnalytics] = useState<OrganizerAnalyticsSummary | null>(null);
  const [allEvents, setAllEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [csvBusyId, setCsvBusyId] = useState<string | null>(null);

  // Stress-Test Lab state
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [seatsPerRequest, setSeatsPerRequest] = useState<number>(2);
  const [autoRelease, setAutoRelease] = useState<boolean>(true);
  const [stressBusy, setStressBusy] = useState<boolean>(false);
  const [stressReport, setStressReport] = useState<StressTestReport | null>(null);
  const [stressError, setStressError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [anRes, evRes] = await Promise.all([getOrganizerAnalytics(), listEvents()]);
      setAnalytics(anRes);
      setAllEvents(evRes.events);
      setSelectedEventId((prev) => {
        if (prev && evRes.events.some((e) => e.id === prev)) return prev;
        return evRes.events[0]?.id ?? '';
      });
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load organizer analytics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleDownloadCsv(eventId: string) {
    setCsvBusyId(eventId);
    setError(null);
    try {
      await downloadAttendeesCsv(eventId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to download attendees CSV');
    } finally {
      setCsvBusyId(null);
    }
  }

  async function handleRunStressTest() {
    if (!selectedEventId) return;
    setStressBusy(true);
    setStressError(null);
    try {
      const report = await runEventStressTest(selectedEventId, {
        concurrency: 25,
        seats_per_request: seatsPerRequest,
        auto_release: autoRelease,
      });
      setStressReport(report);
      await loadData();
    } catch (err) {
      setStressError(err instanceof ApiError ? err.message : 'Stress test execution failed');
    } finally {
      setStressBusy(false);
    }
  }

  if (loading) {
    return <div className="sl-card">Loading organizer analytics and concurrency lab...</div>;
  }

  const selectedEvent = allEvents.find((e) => e.id === selectedEventId);

  return (
    <div>
      <section className="sl-hero" style={{ padding: '24px 26px' }}>
        <div className="sl-row-between">
          <div>
            <div className="sl-hero-eyebrow" style={{ marginBottom: 8 }}>
              <ShieldCheckIcon size={14} />
              <span>EVENTRA • Home / Analytics &amp; Stress Lab</span>
            </div>
            <h1 style={{ fontSize: '1.65rem', marginBottom: 4 }}>
              Organizer Analytics &amp; Concurrency Lab
            </h1>
            <p className="sl-hero-sub" style={{ marginBottom: 0 }}>
              Real-time revenue tracking, occupancy health, CSV attendee manifests, and a 25-worker
              PostgreSQL row-lock race simulator.
            </p>
          </div>
          <button type="button" className="sl-btn sl-btn-ghost" onClick={() => void loadData()}>
            Refresh Metrics
          </button>
        </div>
      </section>

      {error && (
        <div className="sl-alert sl-alert-error">
          <span>{error}</span>
          <button type="button" className="sl-btn sl-btn-ghost" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      {analytics && (
        <>
          <section className="sl-stats-grid">
            <div className="sl-stat-card sl-stat-purple">
              <div className="sl-stat-top">
                <span className="sl-stat-label">Total Revenue</span>
                <span className="sl-stat-icon">₹</span>
              </div>
              <span className="sl-stat-value">
                ₹{analytics.total_revenue_inr.toLocaleString('en-IN')}
              </span>
              <span className="sl-stat-sub">
                Includes ₹{analytics.total_addons_revenue_inr.toLocaleString('en-IN')} from add-ons
              </span>
            </div>

            <div className="sl-stat-card sl-stat-mint">
              <div className="sl-stat-top">
                <span className="sl-stat-label">Overall Occupancy</span>
                <span className="sl-stat-icon">
                  <TicketIcon size={18} />
                </span>
              </div>
              <span className="sl-stat-value">{analytics.overall_occupancy_pct}%</span>
              <span className="sl-stat-sub">
                {analytics.total_confirmed_seats} / {analytics.total_capacity} hosted seats booked
              </span>
            </div>

            <div className="sl-stat-card sl-stat-amber">
              <div className="sl-stat-top">
                <span className="sl-stat-label">Active Waitlist</span>
                <span className="sl-stat-icon">
                  <UsersIcon size={18} />
                </span>
              </div>
              <span className="sl-stat-value">{analytics.active_waitlist_count}</span>
              <span className="sl-stat-sub">Priority waitlist demand</span>
            </div>

            <div className="sl-stat-card sl-stat-coral">
              <div className="sl-stat-top">
                <span className="sl-stat-label">Gate Check-Ins</span>
                <span className="sl-stat-icon">
                  <ShieldCheckIcon size={18} />
                </span>
              </div>
              <span className="sl-stat-value">{analytics.checked_in_passes}</span>
              <span className="sl-stat-sub">
                Across {analytics.total_events} hosted event(s)
              </span>
            </div>
          </section>

          <section className="sl-card" style={{ marginBottom: 20 }}>
            <div className="sl-row-between" style={{ marginBottom: 14 }}>
              <div>
                <h2 style={{ margin: 0 }}>Hosted Event Breakdown &amp; Attendee Export</h2>
                <span className="sl-hint" style={{ margin: 0 }}>
                  Per-event revenue, seat occupancy, waitlist queue, and verified CSV export
                </span>
              </div>
              <button type="button" className="sl-btn sl-btn-primary" onClick={onOpenCreate}>
                + Host New Event
              </button>
            </div>

            {analytics.events.length === 0 ? (
              <div className="sl-hint" style={{ padding: '14px 0' }}>
                You haven’t hosted any events under this account yet. Click{' '}
                <strong>+ Host New Event</strong> to launch one and inspect live revenue and CSV
                exports, or run the 25-User Concurrency Stress-Test Lab below on any live event!
              </div>
            ) : (
              <div className="sl-analytics-list">
                {analytics.events.map((ev) => (
                  <div key={ev.event_id} className="sl-analytics-row">
                    <div className="sl-row-between" style={{ alignItems: 'flex-start' }}>
                      <div>
                        <div className="sl-actions">
                          <strong style={{ fontSize: '1.05rem' }}>{ev.name}</strong>
                          <span className="sl-pill sl-pill-purple">{ev.category}</span>
                          {ev.waitlist_waiting > 0 && (
                            <span className="sl-pill sl-pill-amber">
                              {ev.waitlist_waiting} waiting
                            </span>
                          )}
                        </div>
                        <div className="sl-meta-line" style={{ marginTop: 4 }}>
                          <CalendarIcon />
                          {new Date(ev.event_date).toLocaleString()} •{' '}
                          {[ev.venue || 'Venue TBA', ev.city].filter(Boolean).join(', ')}
                        </div>
                      </div>

                      <div className="sl-actions">
                        <div style={{ textAlign: 'right', marginRight: 6 }}>
                          <div style={{ fontWeight: 800, fontSize: '1.05rem', color: 'var(--navy)' }}>
                            ₹{ev.total_revenue_inr.toLocaleString('en-IN')}
                          </div>
                          <div className="sl-hint" style={{ fontSize: '0.74rem', margin: 0 }}>
                            Tickets ₹{ev.ticket_revenue_inr.toLocaleString('en-IN')} • Add-ons ₹
                            {ev.addons_revenue_inr.toLocaleString('en-IN')}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="sl-btn sl-btn-mint"
                          disabled={csvBusyId === ev.event_id}
                          onClick={() => void handleDownloadCsv(ev.event_id)}
                        >
                          {csvBusyId === ev.event_id ? 'Exporting...' : 'Download Attendees CSV'}
                        </button>
                      </div>
                    </div>

                    <div style={{ marginTop: 10 }}>
                      <div className="sl-inv-header">
                        <span>
                          Occupancy: {ev.confirmed_bookings} booked • {ev.active_holds} held •{' '}
                          {ev.available_seats} open (Cap {ev.capacity})
                        </span>
                        <strong>{ev.occupancy_pct}% sold</strong>
                      </div>
                      <div className="sl-progress-track">
                        <div
                          className="sl-progress-fill"
                          style={{
                            width: `${Math.min(100, Math.max(0, ev.occupancy_pct))}%`,
                            background:
                              ev.occupancy_pct >= 90
                                ? 'var(--coral)'
                                : ev.occupancy_pct >= 50
                                  ? 'var(--purple)'
                                  : 'var(--mint)',
                          }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* Concurrency Stress-Test Simulator */}
      <section className="sl-card">
        <div className="sl-row-between" style={{ marginBottom: 12 }}>
          <div>
            <div className="sl-actions">
              <span className="sl-pill sl-pill-purple">CONCURRENCY LAB</span>
              <h2 style={{ margin: 0 }}>25 Parallel Users Race Demo</h2>
            </div>
            <p className="sl-hint" style={{ margin: '4px 0 0' }}>
              Launches 25 simultaneous PostgreSQL transactions hitting{' '}
              <code>SELECT ... FOR UPDATE</code> on the exact same event row to prove zero oversells.
            </p>
          </div>
          {stressReport && (
            <span
              className={`sl-pill ${
                stressReport.zero_oversell_verified ? 'sl-pill-mint' : 'sl-pill-coral'
              }`}
              style={{ fontSize: '0.82rem', padding: '7px 14px' }}
            >
              <ShieldCheckIcon size={15} />{' '}
              {stressReport.zero_oversell_verified
                ? '0 Oversells Guaranteed (PostgreSQL FOR UPDATE)'
                : 'Reconciliation Warning'}
            </span>
          )}
        </div>

        <div className="sl-stress-controls">
          <div className="sl-form-group" style={{ marginBottom: 0, flex: 2 }}>
            <label htmlFor="stress-event-select">Target Event</label>
            <select
              id="stress-event-select"
              value={selectedEventId}
              disabled={stressBusy || allEvents.length === 0}
              onChange={(e) => setSelectedEventId(e.target.value)}
            >
              {allEvents.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.name} ({ev.available_seats}/{ev.capacity} available)
                </option>
              ))}
            </select>
          </div>

          <div className="sl-form-group" style={{ marginBottom: 0, flex: 1 }}>
            <label htmlFor="stress-seats-select">Seats / Concurrent Request</label>
            <select
              id="stress-seats-select"
              value={seatsPerRequest}
              disabled={stressBusy}
              onChange={(e) => setSeatsPerRequest(Number(e.target.value))}
            >
              {[1, 2, 3, 5, 10].map((n) => (
                <option key={n} value={n}>
                  {n} seat(s) × 25 = {n * 25} demanded
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="sl-btn sl-btn-primary"
              disabled={stressBusy || !selectedEventId}
              onClick={() => void handleRunStressTest()}
            >
              {stressBusy
                ? 'Running 25 Parallel Transactions...'
                : 'Simulate 25 Simultaneous Seat Requests'}
            </button>
          </div>
        </div>

        <div className="sl-row-between" style={{ marginTop: 10 }}>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              fontSize: '0.84rem',
              color: 'var(--muted)',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={autoRelease}
              disabled={stressBusy}
              onChange={(e) => setAutoRelease(e.target.checked)}
            />
            Auto-release simulated holds after peak reconciliation check (keeps event ready to re-test)
          </label>
          {selectedEvent && (
            <span className="sl-mono">
              Current open seats: {selectedEvent.available_seats} of {selectedEvent.capacity}
            </span>
          )}
        </div>

        {stressError && (
          <div className="sl-alert sl-alert-error" style={{ marginTop: 12 }}>
            {stressError}
          </div>
        )}

        {stressReport && (
          <div style={{ marginTop: 16 }}>
            <div className="sl-stress-summary-grid">
              <div>
                <span>Before Race Open</span>
                <strong>{stressReport.before_available}</strong>
              </div>
              <div>
                <span>Winners (201 Held)</span>
                <strong style={{ color: 'var(--mint-ink)' }}>
                  {stressReport.winners_count} ({stressReport.seats_captured} seats)
                </strong>
              </div>
              <div>
                <span>Rejected (409 Conflict)</span>
                <strong style={{ color: '#fb7185' }}>{stressReport.rejected_count}</strong>
              </div>
              <div>
                <span>Oversold Seats</span>
                <strong style={{ color: 'var(--mint-ink)' }}>{stressReport.oversold_seats}</strong>
              </div>
              <div>
                <span>Peak Held + Booked / Cap</span>
                <strong>
                  {stressReport.peak_active_holds + stressReport.peak_confirmed_bookings} /{' '}
                  {stressReport.capacity}
                </strong>
              </div>
              <div>
                <span>Total Race Time</span>
                <strong>{stressReport.total_elapsed_ms} ms</strong>
              </div>
            </div>

            <div className="sl-race-log" role="log" aria-label="25 concurrent race results">
              {stressReport.results.map((r) => (
                <div
                  key={r.request_index}
                  className={`sl-race-item ${
                    r.outcome === 'WON' ? 'sl-race-won' : 'sl-race-rejected'
                  }`}
                >
                  <span className="sl-mono" style={{ minWidth: 74, fontWeight: 700 }}>
                    User #{String(r.request_index).padStart(2, '0')}
                  </span>
                  <span
                    className={`sl-pill ${
                      r.outcome === 'WON' ? 'sl-pill-mint' : 'sl-pill-coral'
                    }`}
                  >
                    {r.http_status} {r.outcome === 'WON' ? 'LOCKED' : 'SOLD OUT / 409'}
                  </span>
                  <span style={{ flex: 1, fontSize: '0.84rem' }}>{r.message}</span>
                  <span className="sl-mono">{r.duration_ms} ms</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
