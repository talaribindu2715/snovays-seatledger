import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { resolveClientLayoutMode } from '../addons';
import { BookingItem } from '../types';
import { BusRouteTracker } from './BusRouteTracker';
import { CalendarIcon, EventraLogo, MapPinIcon, formatTicketCode } from './Icons';
import { PassLifecycleTracker } from './LiveStatusTracker';

interface QrPassModalProps {
  booking: BookingItem;
  onClose: () => void;
}

export function QrPassModal({ booking, onClose }: QrPassModalProps) {
  const [qrSvg, setQrSvg] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const [showBusMap, setShowBusMap] = useState(false);
  const ticketCode = formatTicketCode(booking.ticket_code, booking.id);
  const isBusPass =
    resolveClientLayoutMode(booking.event_category, booking.event_name, booking.event_venue) ===
    'bus';

  useEffect(() => {
    let active = true;
    const payload = JSON.stringify({
      app: 'EVENTRA',
      ticket_code: ticketCode,
      booking_id: booking.id,
      event_id: booking.event_id,
      seats: booking.seat_labels?.length ? booking.seat_labels : booking.seats,
    });
    QRCode.toString(payload, {
      type: 'svg',
      margin: 1,
      width: 176,
      color: { dark: '#20243A', light: '#FFFFFF' },
    })
      .then((svg) => {
        if (active) setQrSvg(svg);
      })
      .catch(() => {
        if (active) setQrSvg('');
      });
    return () => {
      active = false;
    };
  }, [booking, ticketCode]);

  const seatsLabel =
    booking.seat_display_labels && booking.seat_display_labels.length > 0
      ? booking.seat_display_labels.join(', ')
      : booking.seat_labels && booking.seat_labels.length > 0
        ? booking.seat_labels.join(', ')
        : `${booking.seats} seat(s)`;
  const paidLabel =
    typeof booking.total_paid_inr === 'number'
      ? booking.total_paid_inr === 0
        ? 'Free'
        : `₹${booking.total_paid_inr.toLocaleString('en-IN')}`
      : 'Confirmed';

  const addonsList = booking.addons_json ?? [];

  function formatIcsDate(date: Date): string {
    return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  }

  function handleDownloadIcs() {
    const start = new Date(booking.event_date);
    const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
    const location = [booking.event_venue || 'Venue TBA', booking.event_city]
      .filter(Boolean)
      .join(', ');
    const descriptionParts = [
      `EVENTRA Digital E-Ticket: ${ticketCode}`,
      `Seats: ${seatsLabel}`,
      booking.boarding_point ? `Boarding: ${booking.boarding_point}` : '',
      booking.dropping_point ? `Dropping: ${booking.dropping_point}` : '',
      addonsList.length > 0
        ? `Add-ons: ${addonsList.map((a) => a.name).join(', ')}`
        : '',
      `Booking ID: ${booking.id}`,
    ].filter(Boolean);

    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//EVENTRA//Ticketing//EN',
      'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      `UID:${booking.id}@eventra.app`,
      `DTSTAMP:${formatIcsDate(new Date())}`,
      `DTSTART:${formatIcsDate(start)}`,
      `DTEND:${formatIcsDate(end)}`,
      `SUMMARY:${booking.event_name.replace(/[\r\n,;]/g, ' ')}`,
      `LOCATION:${location.replace(/[\r\n,;]/g, ' ')}`,
      `DESCRIPTION:${descriptionParts.join('\\n').replace(/[\r\n]/g, ' ')}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `eventra-${ticketCode.toLowerCase()}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function handleCopyShare() {
    const lines = [
      `EVENTRA Pass • ${booking.event_name}`,
      `Ticket Code: ${ticketCode}`,
      `When: ${new Date(booking.event_date).toLocaleString()}`,
      `Where: ${[booking.event_venue || 'Venue TBA', booking.event_city].filter(Boolean).join(', ')}`,
      `Seats: ${seatsLabel}`,
      booking.boarding_point ? `Boarding: ${booking.boarding_point}` : '',
      booking.dropping_point ? `Dropping: ${booking.dropping_point}` : '',
      `Booking ID: ${booking.id}`,
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore clipboard errors in restricted contexts
    }
  }

  return (
    <div
      className="sl-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={showBusMap ? 'sl-wide-modal' : 'sl-pass-modal'}
        role="dialog"
        aria-modal="true"
        aria-labelledby="qr-pass-title"
      >
        <div className="sl-pass-header">
          <EventraLogo light />
          <div className="sl-actions">
            {booking.checked_in_at ? (
              <span className="sl-pill sl-pill-mint">CHECKED IN</span>
            ) : (
              <span className="sl-pill sl-pill-cat">DIGITAL E-TICKET</span>
            )}
            <button
              type="button"
              className="sl-modal-close"
              style={{ color: '#fff' }}
              aria-label="Close E-ticket"
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </div>

        <div className="sl-pass-body" style={{ overflowY: 'auto', maxHeight: '78vh' }}>
          {showBusMap && isBusPass ? (
            <>
              <BusRouteTracker
                eventName={booking.event_name}
                city={booking.event_city}
                venue={booking.event_venue}
                eventDate={booking.event_date}
                boardingPoint={booking.boarding_point}
                droppingPoint={booking.dropping_point}
                seatLabels={
                  booking.seat_display_labels && booking.seat_display_labels.length > 0
                    ? booking.seat_display_labels
                    : booking.seat_labels
                }
                ticketCode={booking.ticket_code}
                bookingId={booking.id}
              />
              <div className="sl-actions" style={{ marginTop: 14 }}>
                <button
                  type="button"
                  className="sl-btn sl-btn-primary"
                  style={{ flex: 1 }}
                  onClick={() => setShowBusMap(false)}
                >
                  Back to Digital E-Ticket
                </button>
                <button type="button" className="sl-btn sl-btn-ghost" onClick={onClose}>
                  Close
                </button>
              </div>
            </>
          ) : (
            <>
              <h3 id="qr-pass-title" style={{ margin: '0 0 8px', fontSize: '1.25rem' }}>
                {booking.event_name}
              </h3>
              <div className="sl-event-meta" style={{ marginTop: 0, marginBottom: 14 }}>
                <span className="sl-meta-line">
                  <CalendarIcon />
                  {new Date(booking.event_date).toLocaleString()}
                </span>
                <span className="sl-meta-line">
                  <MapPinIcon />
                  {[booking.event_venue || 'Venue TBA', booking.event_city].filter(Boolean).join(', ')}
                </span>
              </div>

              <div className="sl-pass-details-grid">
                <div>
                  <span>Attendee</span>
                  <strong>{booking.attendee_name || 'EVENTRA Guest'}</strong>
                </div>
                <div>
                  <span>Seats</span>
                  <strong>{seatsLabel}</strong>
                </div>
                <div>
                  <span>Amount Paid</span>
                  <strong>{paidLabel}</strong>
                </div>
                <div>
                  <span>Ticket Code</span>
                  <strong style={{ fontFamily: 'monospace', color: 'var(--purple)' }}>
                    {ticketCode}
                  </strong>
                </div>
                {booking.boarding_point && (
                  <div>
                    <span>Boarding Point</span>
                    <strong>{booking.boarding_point}</strong>
                  </div>
                )}
                {booking.dropping_point && (
                  <div>
                    <span>Dropping Point</span>
                    <strong>{booking.dropping_point}</strong>
                  </div>
                )}
                {addonsList.length > 0 && (
                  <div style={{ gridColumn: '1 / -1' }}>
                    <span>Included Add-Ons</span>
                    <strong>{addonsList.map((a) => `${a.name} (₹${a.price_inr})`).join(' • ')}</strong>
                  </div>
                )}
                {booking.transferred_from_email && (
                  <div style={{ gridColumn: '1 / -1' }}>
                    <span>Gifted / Transferred By</span>
                    <strong>{booking.transferred_from_email}</strong>
                  </div>
                )}
              </div>

              <PassLifecycleTracker booking={booking} />

              <div className="sl-pass-perforation" />

              <div className="sl-pass-qr-wrap">
                {qrSvg ? (
                  <div
                    className="sl-qr-box"
                    dangerouslySetInnerHTML={{ __html: qrSvg }}
                    aria-label={`QR Code for ${ticketCode}`}
                  />
                ) : (
                  <div className="sl-qr-box">Generating QR...</div>
                )}
                <div className="sl-mono" style={{ marginTop: 8 }}>
                  Booking ID: {booking.id}
                </div>
              </div>

              <div className="sl-actions" style={{ marginTop: 14 }}>
                {isBusPass && (
                  <button
                    type="button"
                    className="sl-btn sl-btn-purple"
                    style={{ width: '100%' }}
                    onClick={() => setShowBusMap(true)}
                  >
                    Track Live Bus &amp; GPS Route Map
                  </button>
                )}
                <button
                  type="button"
                  className="sl-btn sl-btn-mint"
                  style={{ flex: 1 }}
                  onClick={handleDownloadIcs}
                >
                  Add to Calendar (.ics)
                </button>
                <button
                  type="button"
                  className="sl-btn sl-btn-ghost"
                  style={{ flex: 1 }}
                  onClick={() => void handleCopyShare()}
                >
                  {copied ? 'Copied Pass Details!' : 'Copy / Share Pass Details'}
                </button>
              </div>

              <div className="sl-actions" style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="sl-btn sl-btn-primary"
                  style={{ flex: 1 }}
                  onClick={() => window.print()}
                >
                  Print / Save Pass
                </button>
                <button type="button" className="sl-btn sl-btn-ghost" onClick={onClose}>
                  Close
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
