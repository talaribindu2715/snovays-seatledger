import React, { useCallback, useEffect, useRef, useState } from 'react';
import { resolveClientLayoutMode } from '../addons';
import { ApiError, cancelBooking, cancelHold, getMyBookings, transferPass } from '../api';
import { BookingItem, HoldItem } from '../types';
import { BusRouteModal } from './BusRouteTracker';
import { CheckoutModal } from './CheckoutModal';
import {
  CalendarIcon,
  ClockIcon,
  MapPinIcon,
  QrCodeIcon,
  ShieldCheckIcon,
  TicketIcon,
  formatTicketCode,
} from './Icons';
import { PassLifecycleTracker } from './LiveStatusTracker';
import { QrPassModal } from './QrPassModal';

function formatCountdown(expiresAt: string, nowMs: number): { label: string; expired: boolean } {
  const diffMs = new Date(expiresAt).getTime() - nowMs;
  if (diffMs <= 0) {
    return { label: 'Expired (releasing)', expired: true };
  }
  const totalSec = Math.ceil(diffMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return {
    label: `${mins}:${secs.toString().padStart(2, '0')} remaining`,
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
  const [checkoutTarget, setCheckoutTarget] = useState<{ hold: HoldItem; key: string } | null>(null);
  const [qrPassBooking, setQrPassBooking] = useState<BookingItem | null>(null);
  const [trackBusBooking, setTrackBusBooking] = useState<BookingItem | null>(null);
  const [transferTarget, setTransferTarget] = useState<BookingItem | null>(null);
  const [transferEmail, setTransferEmail] = useState('');
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);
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

  function handleOpenCheckout(hold: HoldItem) {
    const key = getOrCreateIdempotencyKey(hold.id);
    setError(null);
    setNotice(null);
    setCheckoutTarget({ hold, key });
  }

  async function handleCheckoutConfirmed(booking: BookingItem) {
    const formattedCode = formatTicketCode(booking.ticket_code, booking.id);
    const codeMsg = formattedCode ? ` • Ticket Code ${formattedCode}` : '';
    setNotice(
      `Confirmed booking ${booking.id.slice(0, 8)} (${booking.seats} seat(s))${codeMsg}. Open View QR E-Ticket below!`
    );
    setCheckoutTarget(null);
    await refresh();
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

  async function handleTransferSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!transferTarget) return;
    setTransferBusy(true);
    setTransferError(null);
    try {
      const res = await transferPass(transferTarget.id, transferEmail);
      setTransferTarget(null);
      setTransferEmail('');
      setNotice(
        `Pass transferred atomically to ${res.recipient.name} (${res.recipient.email}). Previous QR ticket code has been rotated and invalidated.`
      );
      await refresh();
    } catch (err) {
      setTransferError(err instanceof ApiError ? err.message : 'Failed to transfer pass');
    } finally {
      setTransferBusy(false);
    }
  }

  if (loading) {
    return <div className="sl-card">Loading your holds and bookings...</div>;
  }

  const activeHolds = holds.filter((h) => h.status === 'ACTIVE');
  const confirmedBookings = bookings.filter((b) => b.status === 'CONFIRMED');
  const cancelledBookings = bookings.filter((b) => b.status === 'CANCELLED');
  const pastHolds = holds.filter((h) => h.status !== 'ACTIVE');

  return (
    <div>
      <section className="sl-hero" style={{ padding: '24px 26px' }}>
        <div className="sl-row-between">
          <div>
            <div className="sl-hero-eyebrow" style={{ marginBottom: 8 }}>
              <TicketIcon size={14} />
              <span>EVENTRA • Home / My Passes</span>
            </div>
            <h1 style={{ fontSize: '1.65rem', marginBottom: 4 }}>My Passes &amp; Seat Holds</h1>
            <p className="sl-hero-sub" style={{ marginBottom: 0 }}>
              Find Events. Book Moments. Confirm active holds before the TTL expires using your Idempotency-Key.
            </p>
          </div>
          <button type="button" className="sl-btn sl-btn-ghost" onClick={refresh}>
            Refresh Passes
          </button>
        </div>
      </section>

      <section className="sl-stats-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
        <div className="sl-stat-card sl-stat-amber">
          <div className="sl-stat-top">
            <span className="sl-stat-label">Active Holds</span>
            <span className="sl-stat-icon">
              <ClockIcon size={18} />
            </span>
          </div>
          <span className="sl-stat-value">{activeHolds.length}</span>
          <span className="sl-stat-sub">Awaiting confirmation</span>
        </div>

        <div className="sl-stat-card sl-stat-mint">
          <div className="sl-stat-top">
            <span className="sl-stat-label">Confirmed Bookings</span>
            <span className="sl-stat-icon">
              <ShieldCheckIcon />
            </span>
          </div>
          <span className="sl-stat-value">{confirmedBookings.length}</span>
          <span className="sl-stat-sub">Guaranteed seats</span>
        </div>

        <div className="sl-stat-card sl-stat-coral">
          <div className="sl-stat-top">
            <span className="sl-stat-label">Cancelled Bookings</span>
            <span className="sl-stat-icon">
              <TicketIcon />
            </span>
          </div>
          <span className="sl-stat-value">{cancelledBookings.length}</span>
          <span className="sl-stat-sub">Returned to inventory</span>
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
      {notice && (
        <div className="sl-alert sl-alert-success">
          <span>{notice}</span>
          <button type="button" className="sl-btn sl-btn-ghost" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* Active Holds Section */}
      <section className="sl-card">
        <div className="sl-row-between">
          <h3 style={{ margin: 0 }}>Active Holds ({activeHolds.length})</h3>
          <span className="sl-pill sl-pill-amber">Temporary Hold</span>
        </div>

        {activeHolds.length === 0 ? (
          <p className="sl-hint" style={{ marginTop: 12 }}>
            No active holds. Visit Discover to place a seat hold.
          </p>
        ) : (
          activeHolds.map((hold) => {
            const countdown = formatCountdown(hold.expires_at, nowMs);
            const idemKey = getOrCreateIdempotencyKey(hold.id);
            return (
              <div key={hold.id} className="sl-booking-item">
                <div className="sl-row-between">
                  <div>
                    <div className="sl-actions">
                      <strong>{hold.event_name}</strong>
                      <span className="sl-pill sl-pill-purple">
                        {hold.seat_display_labels && hold.seat_display_labels.length > 0
                          ? hold.seat_display_labels.join(', ')
                          : hold.seat_labels && hold.seat_labels.length > 0
                            ? hold.seat_labels.join(', ')
                            : `${hold.seats} seat(s)`}
                      </span>
                      <span className="sl-pill sl-pill-amber">ACTIVE HOLD</span>
                    </div>
                    <div className="sl-event-meta" style={{ flexDirection: 'row', gap: 14, flexWrap: 'wrap' }}>
                      <span className="sl-meta-line">
                        <CalendarIcon />
                        {new Date(hold.event_date).toLocaleString()}
                      </span>
                      <span className="sl-meta-line">
                        <MapPinIcon />
                        {[hold.event_venue || 'Venue TBA', hold.event_city].filter(Boolean).join(', ')}
                      </span>
                    </div>
                    {(hold.boarding_point || hold.dropping_point) && (
                      <div className="sl-actions" style={{ marginTop: 8 }}>
                        {hold.boarding_point && (
                          <span className="sl-pill sl-pill-cat">Boarding: {hold.boarding_point}</span>
                        )}
                        {hold.dropping_point && (
                          <span className="sl-pill sl-pill-cat">Dropping: {hold.dropping_point}</span>
                        )}
                      </div>
                    )}
                  </div>
                  <span className={`sl-pill ${countdown.expired ? 'sl-pill-muted' : 'sl-pill-coral'}`}>
                    <ClockIcon size={13} />
                    {countdown.label}
                  </span>
                </div>

                <div className="sl-mono" style={{ marginTop: 8 }}>
                  Hold ID: {hold.id} • Idempotency-Key: {idemKey}
                </div>

                <div className="sl-actions" style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className="sl-btn sl-btn-primary"
                    disabled={busyId === hold.id || countdown.expired}
                    onClick={() => handleOpenCheckout(hold)}
                  >
                    Confirm &amp; Pay
                  </button>
                  <button
                    type="button"
                    className="sl-btn sl-btn-ghost"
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
      </section>

      {/* Confirmed Bookings Section */}
      <section className="sl-card">
        <div className="sl-row-between">
          <h3 style={{ margin: 0 }}>Confirmed Bookings ({confirmedBookings.length})</h3>
          <span className="sl-pill sl-pill-mint">CONFIRMED</span>
        </div>

        {confirmedBookings.length === 0 ? (
          <p className="sl-hint" style={{ marginTop: 12 }}>
            No confirmed bookings yet.
          </p>
        ) : (
          confirmedBookings.map((booking) => {
            const seatLabelText =
              booking.seat_display_labels && booking.seat_display_labels.length > 0
                ? booking.seat_display_labels.join(', ')
                : booking.seat_labels && booking.seat_labels.length > 0
                  ? booking.seat_labels.join(', ')
                  : `${booking.seats} seat(s)`;
            const paidBadge =
              typeof booking.total_paid_inr === 'number'
                ? booking.total_paid_inr === 0
                  ? 'Free'
                  : `₹${booking.total_paid_inr.toLocaleString('en-IN')}`
                : null;

            return (
              <div key={booking.id} className="sl-booking-item">
                <div className="sl-row-between">
                  <div>
                    <div className="sl-actions">
                      <strong>{booking.event_name}</strong>
                      <span className="sl-pill sl-pill-purple">{seatLabelText}</span>
                      {paidBadge && <span className="sl-pill sl-pill-cat">{paidBadge}</span>}
                      {(() => {
                        const displayCode = formatTicketCode(booking.ticket_code, booking.id);
                        return displayCode ? (
                          <span className="sl-pill sl-pill-amber" style={{ fontFamily: 'monospace' }}>
                            {displayCode}
                          </span>
                        ) : null;
                      })()}
                      {booking.transferred_from_email && (
                        <span className="sl-pill sl-pill-purple">
                          Gifted by {booking.transferred_from_email}
                        </span>
                      )}
                      {booking.checked_in_at ? (
                        <span className="sl-pill sl-pill-mint">CHECKED IN</span>
                      ) : (
                        <span className="sl-pill sl-pill-mint">CONFIRMED</span>
                      )}
                    </div>
                    <div
                      className="sl-event-meta"
                      style={{ flexDirection: 'row', gap: 14, flexWrap: 'wrap' }}
                    >
                      <span className="sl-meta-line">
                        <CalendarIcon />
                        {new Date(booking.event_date).toLocaleString()}
                      </span>
                      <span className="sl-meta-line">
                        <MapPinIcon />
                        {[booking.event_venue || 'Venue TBA', booking.event_city]
                          .filter(Boolean)
                          .join(', ')}
                      </span>
                    </div>
                    {(booking.boarding_point ||
                      booking.dropping_point ||
                      (booking.addons_json && booking.addons_json.length > 0)) && (
                        <div className="sl-actions" style={{ marginTop: 8 }}>
                          {booking.boarding_point && (
                            <span className="sl-pill sl-pill-cat">
                              Boarding: {booking.boarding_point}
                            </span>
                          )}
                          {booking.dropping_point && (
                            <span className="sl-pill sl-pill-cat">
                              Dropping: {booking.dropping_point}
                            </span>
                          )}
                          {(booking.addons_json ?? []).map((a) => (
                            <span key={a.id} className="sl-pill sl-pill-mint">
                              + {a.name}
                            </span>
                          ))}
                        </div>
                      )}
                  </div>
                  <div className="sl-actions">
                    {resolveClientLayoutMode(
                      booking.event_category,
                      booking.event_name,
                      booking.event_venue
                    ) === 'bus' && (
                      <button
                        type="button"
                        className="sl-btn sl-btn-mint"
                        onClick={() => setTrackBusBooking(booking)}
                      >
                        Track Live Bus
                      </button>
                    )}
                    <button
                      type="button"
                      className="sl-btn sl-btn-primary"
                      onClick={() => setQrPassBooking(booking)}
                    >
                      <QrCodeIcon size={16} />
                      <span>View E-Ticket</span>
                    </button>
                    {!booking.checked_in_at && (
                      <button
                        type="button"
                        className="sl-btn sl-btn-ghost"
                        disabled={busyId === booking.id}
                        onClick={() => {
                          setTransferTarget(booking);
                          setTransferEmail('');
                          setTransferError(null);
                        }}
                      >
                        Transfer Pass
                      </button>
                    )}
                    <button
                      type="button"
                      className="sl-btn sl-btn-coral"
                      disabled={busyId === booking.id}
                      onClick={() => handleCancelBooking(booking.id)}
                    >
                      {busyId === booking.id ? 'Cancelling...' : 'Cancel Booking'}
                    </button>
                  </div>
                </div>
                <div className="sl-mono" style={{ marginTop: 8 }}>
                  Booking ID: {booking.id} • Hold ID: {booking.hold_id}
                  {booking.promo_code ? ` • Promo: ${booking.promo_code}` : ''} • Booked{' '}
                  {new Date(booking.created_at).toLocaleString()}
                </div>
                <PassLifecycleTracker booking={booking} compact />
              </div>
            );
          })
        )}
      </section>

      {/* Cancelled Bookings Section */}
      <section className="sl-card">
        <div className="sl-row-between">
          <h3 style={{ margin: 0 }}>Cancelled Bookings ({cancelledBookings.length})</h3>
          <span className="sl-pill sl-pill-muted">CANCELLED</span>
        </div>

        {cancelledBookings.length === 0 ? (
          <p className="sl-hint" style={{ marginTop: 12 }}>
            No cancelled bookings.
          </p>
        ) : (
          cancelledBookings.map((booking) => (
            <div key={booking.id} className="sl-booking-item">
              <div className="sl-row-between">
                <div>
                  <div className="sl-actions">
                    <strong>{booking.event_name}</strong>
                    <span className="sl-pill sl-pill-muted">{booking.seats} seat(s)</span>
                  </div>
                  <div className="sl-mono" style={{ marginTop: 4 }}>
                    Booking ID: {booking.id} • Hold ID: {booking.hold_id}
                  </div>
                </div>
                <span className="sl-pill sl-pill-muted">CANCELLED</span>
              </div>
            </div>
          ))
        )}
      </section>

      {pastHolds.length > 0 && (
        <section className="sl-card">
          <h3 style={{ marginBottom: 4 }}>Hold History ({pastHolds.length})</h3>
          {pastHolds.map((hold) => (
            <div key={hold.id} className="sl-booking-item sl-row-between">
              <div>
                <strong>{hold.event_name}</strong> ({hold.seats} seat(s))
                <div className="sl-mono">{hold.id}</div>
              </div>
              <span
                className={`sl-pill ${hold.status === 'CONFIRMED' ? 'sl-pill-mint' : 'sl-pill-muted'
                  }`}
              >
                {hold.status}
              </span>
            </div>
          ))}
        </section>
      )}

      {checkoutTarget && (
        <CheckoutModal
          hold={checkoutTarget.hold}
          idempotencyKey={checkoutTarget.key}
          onClose={() => setCheckoutTarget(null)}
          onConfirmed={(booking) => void handleCheckoutConfirmed(booking)}
        />
      )}

      {qrPassBooking && (
        <QrPassModal booking={qrPassBooking} onClose={() => setQrPassBooking(null)} />
      )}

      {trackBusBooking && (
        <BusRouteModal
          eventName={trackBusBooking.event_name}
          city={trackBusBooking.event_city}
          venue={trackBusBooking.event_venue}
          eventDate={trackBusBooking.event_date}
          boardingPoint={trackBusBooking.boarding_point}
          droppingPoint={trackBusBooking.dropping_point}
          seatLabels={
            trackBusBooking.seat_display_labels && trackBusBooking.seat_display_labels.length > 0
              ? trackBusBooking.seat_display_labels
              : trackBusBooking.seat_labels
          }
          ticketCode={trackBusBooking.ticket_code}
          bookingId={trackBusBooking.id}
          onClose={() => setTrackBusBooking(null)}
        />
      )}

      {transferTarget && (
        <div
          className="sl-modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !transferBusy) setTransferTarget(null);
          }}
        >
          <div
            className="sl-google-modal"
            style={{ maxWidth: 440 }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="transfer-modal-title"
          >
            <div className="sl-google-modal-header">
              <strong id="transfer-modal-title">Gift / Transfer E-Ticket</strong>
              <button
                type="button"
                className="sl-modal-close"
                disabled={transferBusy}
                onClick={() => setTransferTarget(null)}
              >
                ×
              </button>
            </div>
            <div className="sl-google-modal-body">
              <p className="sl-hint" style={{ marginTop: 0 }}>
                Transferring <strong>{transferTarget.event_name}</strong> ({transferTarget.seats}{' '}
                seat(s)) runs an atomic PostgreSQL transaction and rotates your QR Ticket Code (
                <span style={{ fontFamily: 'monospace' }}>
                  {formatTicketCode(transferTarget.ticket_code, transferTarget.id)}
                </span>
                ) so
                the old QR code is invalidated immediately.
              </p>

              {transferError && <div className="sl-alert sl-alert-error">{transferError}</div>}

              <form onSubmit={handleTransferSubmit}>
                <div className="sl-form-group">
                  <label htmlFor="transfer-recipient-email">Registered Friend’s Email</label>
                  <input
                    id="transfer-recipient-email"
                    type="email"
                    required
                    value={transferEmail}
                    disabled={transferBusy}
                    onChange={(e) => setTransferEmail(e.target.value)}
                    placeholder="friend@example.com"
                  />
                </div>
                <div className="sl-actions">
                  <button
                    type="submit"
                    className="sl-btn sl-btn-primary"
                    style={{ flex: 1 }}
                    disabled={transferBusy}
                  >
                    {transferBusy ? 'Transferring...' : 'Confirm Atomic Transfer'}
                  </button>
                  <button
                    type="button"
                    className="sl-btn sl-btn-ghost"
                    disabled={transferBusy}
                    onClick={() => setTransferTarget(null)}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
