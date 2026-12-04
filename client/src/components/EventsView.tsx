import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  dismissWaitlist,
  getMyWaitlist,
  joinWaitlist,
  listEvents,
  placeHold,
  reconcileEvent,
} from '../api';
import {
  BookingItem,
  EventItem,
  HoldItem,
  ReconciliationReport,
  WaitlistEntryItem,
} from '../types';
import { CheckoutModal } from './CheckoutModal';
import { EventCoverMedia } from './EventCoverMedia';
import {
  CalendarIcon,
  ClockIcon,
  EVENT_CATEGORIES,
  EventCategory,
  MapPinIcon,
  SearchIcon,
  ShieldCheckIcon,
  TicketIcon,
  UsersIcon,
  formatInrPrice,
  formatTicketCode,
  resolveEventCategory,
} from './Icons';
import { resolveClientLayoutMode } from '../addons';
import { BusMiniRouteStrip, BusRouteModal } from './BusRouteTracker';
import { EventLiveStatusPanel } from './LiveStatusTracker';
import { SeatMapModal } from './SeatMapModal';

interface EventsViewProps {
  viewMode: 'home' | 'explore';
  currentUserId?: string;
  initialNotice?: string | null;
  initialSeatMapEventId?: string | null;
  onClearInitialSeatMap?: () => void;
  onDismissNotice?: () => void;
  onHoldChanged: () => void;
  onOpenBookings: () => void;
  onOpenCreate: () => void;
}

function getAvailabilityStatus(ev: EventItem): {
  label: string;
  pillClass: string;
  barColor: string;
} {
  if (ev.available_seats <= 0) {
    return {
      label: 'Sold Out',
      pillClass: 'sl-pill-muted',
      barColor: '#94A3B8',
    };
  }
  const ratio = ev.available_seats / Math.max(1, ev.capacity);
  if (ev.available_seats <= 3 || ratio <= 0.25) {
    return {
      label: 'Filling Fast',
      pillClass: 'sl-pill-coral',
      barColor: 'var(--coral)',
    };
  }
  return {
    label: 'Available',
    pillClass: 'sl-pill-mint',
    barColor: 'var(--mint)',
  };
}

export function EventsView({
  viewMode,
  currentUserId,
  initialNotice,
  initialSeatMapEventId,
  onClearInitialSeatMap,
  onDismissNotice,
  onHoldChanged,
  onOpenBookings,
  onOpenCreate,
}: EventsViewProps) {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(initialNotice ?? null);
  const [recentHold, setRecentHold] = useState<{ hold: HoldItem; event: EventItem } | null>(null);
  const [seatMapEventId, setSeatMapEventId] = useState<string | null>(initialSeatMapEventId ?? null);
  const [routeTrackerEvent, setRouteTrackerEvent] = useState<EventItem | null>(null);
  const [checkoutHold, setCheckoutHold] = useState<{ hold: HoldItem; key: string } | null>(null);
  const [seatCounts, setSeatCounts] = useState<Record<string, number>>({});
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [waitlistEntries, setWaitlistEntries] = useState<WaitlistEntryItem[]>([]);
  const [waitlistBusyEventId, setWaitlistBusyEventId] = useState<string | null>(null);
  const [reconcileReports, setReconcileReports] = useState<Record<string, ReconciliationReport>>({});
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'All' | EventCategory>('All');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const quickConfirmKeyRef = useRef<Map<string, string>>(new Map());
  const openReconcileIdsRef = useRef<string[]>([]);

  useEffect(() => {
    if (initialSeatMapEventId) {
      setSeatMapEventId(initialSeatMapEventId);
      onClearInitialSeatMap?.();
    }
  }, [initialSeatMapEventId, onClearInitialSeatMap]);

  useEffect(() => {
    openReconcileIdsRef.current = Object.keys(reconcileReports);
  }, [reconcileReports]);

  useEffect(() => {
    if (initialNotice) {
      setNotice(initialNotice);
    }
  }, [initialNotice]);

  const syncOpenReconciles = useCallback(async () => {
    const ids = openReconcileIdsRef.current;
    if (ids.length === 0) return;
    const entries = await Promise.all(
      ids.map(async (id) => {
        try {
          const rep = await reconcileEvent(id);
          return [id, rep] as const;
        } catch {
          return null;
        }
      })
    );
    setReconcileReports((prev) => {
      const next = { ...prev };
      for (const item of entries) {
        if (item) {
          next[item[0]] = item[1];
        }
      }
      return next;
    });
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [res, wlRes] = await Promise.all([
        listEvents(),
        getMyWaitlist().catch(() => ({ waitlist: [] as WaitlistEntryItem[] })),
      ]);
      setEvents(res.events);
      setWaitlistEntries(wlRes.waitlist);
      setError(null);
      await syncOpenReconciles();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load events');
    } finally {
      setLoading(false);
    }
  }, [syncOpenReconciles]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [refresh]);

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
      setRecentHold({ hold: res.hold, event: ev });
      await refresh();
      onHoldChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to place hold');
      await refresh();
    } finally {
      setBusyEventId(null);
    }
  }

  function handleOpenQuickCheckout() {
    if (!recentHold) return;
    const holdId = recentHold.hold.id;
    let key = quickConfirmKeyRef.current.get(holdId);
    if (!key) {
      key = crypto.randomUUID();
      quickConfirmKeyRef.current.set(holdId, key);
    }
    setCheckoutHold({
      key,
      hold: {
        ...recentHold.hold,
        event_name: recentHold.event.name,
        event_venue: recentHold.event.venue,
        event_city: recentHold.event.city,
        event_category: recentHold.event.category,
        event_price_inr: recentHold.event.price_inr,
        event_date: recentHold.event.event_date,
      },
    });
  }

  async function handleJoinWaitlist(ev: EventItem) {
    setWaitlistBusyEventId(ev.id);
    setError(null);
    setNotice(null);
    try {
      const requested = seatCounts[ev.id] ?? 1;
      const res = await joinWaitlist(ev.id, requested);
      setNotice(
        res.already_waiting
          ? `You are already on the priority waitlist for "${ev.name}". We will alert you right here as soon as a slot opens!`
          : `Added to Priority Waitlist for "${ev.name}". Keep this dashboard open — you’ll get a live banner the moment a seat frees up!`
      );
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to join waitlist');
      await refresh();
    } finally {
      setWaitlistBusyEventId(null);
    }
  }

  async function handleDismissWaitlist(waitlistId: string) {
    try {
      await dismissWaitlist(waitlistId);
      setWaitlistEntries((prev) => prev.filter((w) => w.id !== waitlistId));
    } catch {
      // ignore dismiss error
    }
  }

  async function handleCheckoutConfirmed(booking: BookingItem) {
    const evName = checkoutHold?.hold.event_name || recentHold?.event.name || 'your event';
    const formattedCode = formatTicketCode(booking.ticket_code, booking.id);
    const codeLabel = formattedCode ? ` • Pass Code ${formattedCode}` : '';
    setNotice(
      `Confirmed ${booking.seats} seat(s) for "${evName}"${codeLabel}. View QR pass in My Passes.`
    );
    setCheckoutHold(null);
    setRecentHold(null);
    await refresh();
    onHoldChanged();
  }

  async function handleReconcile(eventId: string) {
    setError(null);
    try {
      const report = await reconcileEvent(eventId);
      setReconcileReports((prev) => ({ ...prev, [eventId]: report }));
      const res = await listEvents();
      setEvents(res.events);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to reconcile event');
    }
  }

  if (loading) {
    return <div className="sl-card">Loading live events and seat inventory...</div>;
  }

  const totalCapacity = events.reduce((sum, e) => sum + e.capacity, 0);
  const totalAvailable = events.reduce((sum, e) => sum + e.available_seats, 0);
  const totalHeld = events.reduce((sum, e) => sum + e.active_holds, 0);
  const totalConfirmed = events.reduce((sum, e) => sum + e.confirmed_bookings, 0);

  const recentRemainingSec = recentHold
    ? Math.max(0, Math.ceil((new Date(recentHold.hold.expires_at).getTime() - nowMs) / 1000))
    : 0;

  const filteredEvents = events.filter((ev) => {
    const category = resolveEventCategory(ev.category, ev.name, ev.description, ev.venue);
    const matchesCat = selectedCategory === 'All' || category === selectedCategory;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      ev.name.toLowerCase().includes(q) ||
      ev.venue.toLowerCase().includes(q) ||
      (ev.city || '').toLowerCase().includes(q) ||
      ev.description.toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  return (
    <div>
      {/* Hero Section */}
      <section className="sl-hero">
        <div className="sl-hero-eyebrow">
          <ShieldCheckIcon size={14} />
          <span>
            {viewMode === 'explore'
              ? 'EVENTRA • Home / Discover'
              : 'EVENTRA • Real-Time Row-Locked Seat Inventory'}
          </span>
        </div>

        <div className="sl-row-between" style={{ alignItems: 'flex-end' }}>
          <div>
            <h1>{viewMode === 'explore' ? 'Discover Events' : 'Find Events. Book Moments.'}</h1>
            <p className="sl-hero-sub">
              Discover live concerts, hands-on workshops, college events, festivals, and sports. Place
              an instant temporary hold and confirm your seats without overselling.
            </p>
          </div>
          <div className="sl-actions">
            <button type="button" className="sl-btn sl-btn-amber" onClick={onOpenCreate}>
              Host an Event
            </button>
            <button type="button" className="sl-btn sl-btn-ghost" onClick={refresh}>
              Refresh Live Counts
            </button>
          </div>
        </div>

        <div className="sl-hero-controls">
          <div className="sl-search-bar">
            <SearchIcon />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search events, venues, or topics..."
              aria-label="Search events"
            />
          </div>

          <div className="sl-cat-pills" role="group" aria-label="Event categories">
            {(['All', ...EVENT_CATEGORIES] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                className={`sl-cat-pill ${selectedCategory === cat ? 'sl-cat-pill-active' : ''}`}
                onClick={() => setSelectedCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Dashboard Statistics Cards (shown prominently on Home, compact or visible on Explore) */}
      {viewMode === 'home' && (
        <section className="sl-stats-grid" aria-label="Inventory dashboard">
          <div className="sl-stat-card sl-stat-purple">
            <div className="sl-stat-top">
              <span className="sl-stat-label">Total Events</span>
              <span className="sl-stat-icon">
                <TicketIcon />
              </span>
            </div>
            <span className="sl-stat-value">{events.length}</span>
            <span className="sl-stat-sub">{totalCapacity} total seats listed</span>
          </div>

          <div className="sl-stat-card sl-stat-mint">
            <div className="sl-stat-top">
              <span className="sl-stat-label">Available Seats</span>
              <span className="sl-stat-icon">
                <ShieldCheckIcon />
              </span>
            </div>
            <span className="sl-stat-value">{totalAvailable}</span>
            <span className="sl-stat-sub">
              {totalCapacity > 0
                ? `${Math.round((totalAvailable / totalCapacity) * 100)}% open capacity`
                : 'No capacity yet'}
            </span>
          </div>

          <div className="sl-stat-card sl-stat-amber">
            <div className="sl-stat-top">
              <span className="sl-stat-label">Active Holds</span>
              <span className="sl-stat-icon">
                <ClockIcon size={18} />
              </span>
            </div>
            <span className="sl-stat-value">{totalHeld}</span>
            <span className="sl-stat-sub">Short-lived TTL reservations</span>
          </div>

          <div className="sl-stat-card sl-stat-coral">
            <div className="sl-stat-top">
              <span className="sl-stat-label">Confirmed Bookings</span>
              <span className="sl-stat-icon">
                <UsersIcon />
              </span>
            </div>
            <span className="sl-stat-value">{totalConfirmed}</span>
            <span className="sl-stat-sub">Idempotent confirmed seats</span>
          </div>
        </section>
      )}

      {error && (
        <div className="sl-alert sl-alert-error">
          <span>{error}</span>
          <button type="button" className="sl-btn sl-btn-ghost" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      {notice && (
        <div className="sl-alert sl-alert-success">
          <span>{notice}</span>
          <div className="sl-actions">
            <button type="button" className="sl-btn sl-btn-mint" onClick={onOpenBookings}>
              Open My Passes
            </button>
            <button
              type="button"
              className="sl-btn sl-btn-ghost"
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

      {waitlistEntries
        .filter((w) => w.status === 'NOTIFIED' && w.available_seats > 0)
        .map((wl) => (
          <div key={wl.id} className="sl-waitlist-alert">
            <div className="sl-row-between">
              <div>
                <div className="sl-actions">
                  <span className="sl-pill sl-pill-mint">WAITLIST ALERT</span>
                  <strong>Slot Opened — Claim Your Seat for “{wl.event_name}”!</strong>
                </div>
                <div className="sl-hint" style={{ marginTop: 4 }}>
                  {wl.available_seats} seat(s) just returned to live inventory at{' '}
                  {[wl.event_venue || 'Venue TBA', wl.event_city].filter(Boolean).join(', ')}.
                </div>
              </div>
              <div className="sl-actions">
                <button
                  type="button"
                  className="sl-btn sl-btn-primary"
                  onClick={() => setSeatMapEventId(wl.event_id)}
                >
                  Claim Seat Now
                </button>
                <button
                  type="button"
                  className="sl-btn sl-btn-ghost"
                  onClick={() => void handleDismissWaitlist(wl.id)}
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        ))}

      {recentHold && (
        <div className="sl-hold-banner">
          <div className="sl-row-between">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong>
                  EVENTRA Temporary Hold Active: {recentHold.hold.seats} seat(s)
                  {recentHold.hold.seat_display_labels && recentHold.hold.seat_display_labels.length > 0
                    ? ` (${recentHold.hold.seat_display_labels.join(', ')})`
                    : recentHold.hold.seat_labels && recentHold.hold.seat_labels.length > 0
                      ? ` (${recentHold.hold.seat_labels.join(', ')})`
                      : ''}{' '}
                  for {recentHold.event.name}
                </strong>
                <span className="sl-pill sl-pill-amber">
                  <ClockIcon size={13} />
                  {recentRemainingSec > 0 ? `${recentRemainingSec}s remaining` : 'Expired'}
                </span>
              </div>
              <div className="sl-mono" style={{ marginTop: 4 }}>
                Hold ID: {recentHold.hold.id} • Confirm before timer hits 0:00
              </div>
            </div>

            <div className="sl-actions">
              <button
                type="button"
                className="sl-btn sl-btn-primary"
                disabled={recentRemainingSec <= 0}
                onClick={handleOpenQuickCheckout}
              >
                Checkout &amp; Confirm
              </button>
              <button type="button" className="sl-btn sl-btn-ghost" onClick={onOpenBookings}>
                My Passes
              </button>
              <button type="button" className="sl-btn sl-btn-ghost" onClick={() => setRecentHold(null)}>
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="sl-section-head">
        <h2 style={{ margin: 0 }}>
          {selectedCategory === 'All'
            ? viewMode === 'explore'
              ? 'Discover Events'
              : 'Upcoming Events'
            : selectedCategory}{' '}
          ({filteredEvents.length})
        </h2>
        <span className="sl-hint" style={{ margin: 0 }}>
          Live inventory syncs every 5 seconds
        </span>
      </div>

      {filteredEvents.length === 0 ? (
        <div className="sl-card">
          {events.length === 0
            ? 'No events published yet. Click "Host an Event" to create the first event.'
            : 'No events match your current search or category filter.'}
        </div>
      ) : (
        <div className="sl-events-grid">
          {filteredEvents.map((ev) => {
            const category = resolveEventCategory(ev.category, ev.name, ev.description, ev.venue);
            const status = getAvailabilityStatus(ev);
            const seatsToHold = seatCounts[ev.id] ?? 1;
            const report = reconcileReports[ev.id];
            const openPct = Math.max(
              0,
              Math.min(100, Math.round((ev.available_seats / Math.max(1, ev.capacity)) * 100))
            );
            const priceLabel = formatInrPrice(ev.price_inr);
            const locationLabel = [ev.venue || 'Venue TBA', ev.city].filter(Boolean).join(', ');

            return (
              <article key={ev.id} className="sl-event-card">
                <div className="sl-event-cover">
                  <EventCoverMedia event={ev} />
                  <div className="sl-event-cover-badges">
                    <span className="sl-pill sl-pill-cat">{category}</span>
                    <div className="sl-actions" style={{ gap: 6 }}>
                      <span className="sl-pill sl-pill-price">{priceLabel}</span>
                      <span className={`sl-pill ${status.pillClass}`}>{status.label}</span>
                    </div>
                  </div>
                </div>

                <div className="sl-event-body">
                  <div>
                    <h3 style={{ marginBottom: 4 }}>{ev.name}</h3>
                    <div className="sl-event-meta">
                      <span className="sl-meta-line">
                        <CalendarIcon />
                        {new Date(ev.event_date).toLocaleString()}
                      </span>
                      <span className="sl-meta-line">
                        <MapPinIcon />
                        {locationLabel} • Organized by {ev.organizer_name}
                      </span>
                    </div>
                    {ev.description && (
                      <p style={{ margin: '10px 0 0', fontSize: '0.88rem', color: 'var(--muted)' }}>
                        {ev.description}
                      </p>
                    )}
                    <EventLiveStatusPanel
                      event={ev}
                      compact
                      isOrganizer={Boolean(currentUserId && ev.organizer_id === currentUserId)}
                      onEventUpdated={(updated) =>
                        setEvents((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
                      }
                    />
                    {resolveClientLayoutMode(ev.category, ev.name, ev.venue) === 'bus' && (
                      <BusMiniRouteStrip
                        eventName={ev.name}
                        city={ev.city}
                        venue={ev.venue}
                        eventDate={ev.event_date}
                        liveStage={ev.live_stage}
                        onViewRoute={() => setRouteTrackerEvent(ev)}
                      />
                    )}
                  </div>

                  <div>
                    <div className="sl-inv-wrap">
                      <div className="sl-inv-header">
                        <span>
                          {ev.available_seats} of {ev.capacity} seats left
                        </span>
                        <span style={{ color: 'var(--muted)' }}>{openPct}% open</span>
                      </div>
                      <div className="sl-progress-track">
                        <div
                          className="sl-progress-fill"
                          style={{ width: `${openPct}%`, background: status.barColor }}
                        />
                      </div>
                      <div className="sl-mini-metrics">
                        <div>
                          <strong>{ev.capacity}</strong>
                          <span>Capacity</span>
                        </div>
                        <div>
                          <strong>{ev.available_seats}</strong>
                          <span>Available</span>
                        </div>
                        <div>
                          <strong>{ev.active_holds}</strong>
                          <span>Held</span>
                        </div>
                        <div>
                          <strong>{ev.confirmed_bookings}</strong>
                          <span>Booked</span>
                        </div>
                      </div>
                    </div>

                    <div className="sl-actions" style={{ marginTop: 12 }}>
                      <div className="sl-stepper">
                        <button
                          type="button"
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
                        className="sl-btn sl-btn-primary"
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
                        className="sl-btn sl-btn-ghost"
                        onClick={() => handleReconcile(ev.id)}
                      >
                        Reconcile
                      </button>
                    </div>

                    {ev.available_seats < 1 ? (
                      <div className="sl-actions" style={{ marginTop: 10 }}>
                        {waitlistEntries.some((w) => w.event_id === ev.id) ? (
                          <button
                            type="button"
                            className="sl-btn sl-btn-purple"
                            style={{ width: '100%' }}
                            disabled
                          >
                            On Priority Waitlist • Watching for Openings
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="sl-btn sl-btn-amber"
                            style={{ width: '100%' }}
                            disabled={waitlistBusyEventId === ev.id}
                            onClick={() => void handleJoinWaitlist(ev)}
                          >
                            {waitlistBusyEventId === ev.id
                              ? 'Joining Waitlist...'
                              : 'Join Priority Waitlist'}
                          </button>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="sl-btn sl-btn-mint"
                        style={{ width: '100%', marginTop: 10 }}
                        onClick={() => setSeatMapEventId(ev.id)}
                      >
                        <TicketIcon size={16} />
                        <span>{`Select Seats & Book (${priceLabel})`}</span>
                      </button>
                    )}

                    {report && (
                      <div className="sl-reconcile-box">
                        <div className="sl-row-between">
                          <strong>
                            EVENTRA Ledger Check: {report.reconciled ? 'EXACT MATCH' : 'MISMATCH'}
                          </strong>
                          <span className="sl-mono">
                            {new Date(report.checked_at).toLocaleTimeString()}
                          </span>
                        </div>
                        <div className="sl-mono" style={{ marginTop: 2 }}>
                          {report.capacity} cap - {report.active_holds} holds -{' '}
                          {report.confirmed_bookings} confirmed = {report.available_seats} available
                        </div>
                        <div className="sl-hint" style={{ marginTop: 2 }}>
                          Expired holds: {report.expired_holds} • Cancelled holds:{' '}
                          {report.cancelled_holds} • Cancelled bookings: {report.cancelled_bookings}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {seatMapEventId && (
        <SeatMapModal
          eventId={seatMapEventId}
          currentUserId={currentUserId}
          onEventUpdated={(updated) =>
            setEvents((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
          }
          onClose={() => setSeatMapEventId(null)}
          onHoldPlaced={async (hold) => {
            const matchedEvent =
              events.find((e) => e.id === hold.event_id) ??
              ({
                id: hold.event_id,
                organizer_id: '',
                organizer_name: '',
                name: 'Selected Event',
                description: '',
                venue: '',
                city: '',
                category: 'General',
                price_inr: 0,
                event_date: new Date().toISOString(),
                capacity: hold.seats,
                active_holds: hold.seats,
                confirmed_bookings: 0,
                available_seats: 0,
                created_at: hold.created_at,
              } satisfies EventItem);
            quickConfirmKeyRef.current.set(hold.id, crypto.randomUUID());
            setRecentHold({ hold, event: matchedEvent });
            setSeatMapEventId(null);
            await refresh();
            onHoldChanged();
          }}
        />
      )}

      {checkoutHold && (
        <CheckoutModal
          hold={checkoutHold.hold}
          idempotencyKey={checkoutHold.key}
          onClose={() => setCheckoutHold(null)}
          onConfirmed={(booking) => void handleCheckoutConfirmed(booking)}
        />
      )}

      {routeTrackerEvent && (
        <BusRouteModal
          eventName={routeTrackerEvent.name}
          city={routeTrackerEvent.city}
          venue={routeTrackerEvent.venue}
          eventDate={routeTrackerEvent.event_date}
          liveStage={routeTrackerEvent.live_stage}
          boardingPoint={routeTrackerEvent.boarding_points?.[0] ?? null}
          droppingPoint={routeTrackerEvent.dropping_points?.[0] ?? null}
          onClose={() => setRouteTrackerEvent(null)}
        />
      )}
    </div>
  );
}
