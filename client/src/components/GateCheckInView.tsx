import React, { useState } from 'react';
import { ApiError, checkInPass } from '../api';
import { CheckInResultItem } from '../types';
import {
  CalendarIcon,
  MapPinIcon,
  QrCodeIcon,
  ShieldCheckIcon,
  formatTicketCode,
} from './Icons';

export function GateCheckInView() {
  const [ticketCode, setTicketCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verifiedPass, setVerifiedPass] = useState<CheckInResultItem | null>(null);
  const [history, setHistory] = useState<CheckInResultItem[]>([]);

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = ticketCode.trim().toUpperCase();
    if (!cleaned) {
      setError('Enter a ticket code (e.g. EVT-B49410C7 or B49410C7) to scan.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const primary = cleaned.startsWith('EVT-') ? cleaned : `EVT-${cleaned}`;
      const fallback = cleaned.startsWith('EVT-') ? cleaned.slice(4) : cleaned;

      let res: CheckInResultItem;
      try {
        res = await checkInPass(primary);
      } catch (primaryErr) {
        if (
          primaryErr instanceof ApiError &&
          primaryErr.status === 404 &&
          fallback &&
          fallback !== primary
        ) {
          res = await checkInPass(fallback);
        } else {
          throw primaryErr;
        }
      }

      setVerifiedPass(res);
      setHistory((prev) => [res, ...prev.slice(0, 9)]);
      setTicketCode('');
    } catch (err) {
      setVerifiedPass(null);
      setError(err instanceof ApiError ? err.message : 'Check-in failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ maxWidth: 680, margin: '0 auto' }}>
      <section className="sl-hero" style={{ padding: '24px 26px' }}>
        <div className="sl-hero-eyebrow" style={{ marginBottom: 8 }}>
          <QrCodeIcon size={14} />
          <span>EVENTRA • Organizer Gate Check-In</span>
        </div>
        <h1 style={{ fontSize: '1.65rem', marginBottom: 4 }}>Gate Check-In Scanner</h1>
        <p className="sl-hero-sub" style={{ marginBottom: 0 }}>
          Enter or paste an attendee&apos;s ticket code (both <code>EVT-XXXXXXXX</code> and raw{' '}
          <code>XXXXXXXX</code>) to verify ownership and mark their pass <code>CHECKED_IN</code>{' '}
          atomically once.
        </p>
      </section>

      <section className="sl-card">
        <form onSubmit={handleVerify}>
          <div className="sl-form-group" style={{ marginBottom: 12 }}>
            <label htmlFor="gate-ticket-code">Ticket Code</label>
            <div className="sl-actions">
              <input
                id="gate-ticket-code"
                type="text"
                value={ticketCode}
                onChange={(e) => setTicketCode(e.target.value)}
                placeholder="e.g. EVT-B49410C7 or B49410C7"
                style={{ flex: 1, fontFamily: 'monospace', textTransform: 'uppercase' }}
                disabled={submitting}
              />
              <button type="submit" className="sl-btn sl-btn-primary" disabled={submitting}>
                <ShieldCheckIcon size={16} />
                <span>{submitting ? 'Verifying...' : 'Verify & Check In'}</span>
              </button>
            </div>
            <span className="sl-hint">
              Only passes belonging to events you organize can be checked in here. Duplicate scans
              are automatically rejected.
            </span>
          </div>
        </form>

        {error && <div className="sl-alert sl-alert-error">{error}</div>}

        {verifiedPass && (
          <div className="sl-checkin-success-card">
            <div className="sl-row-between" style={{ marginBottom: 10 }}>
              <strong style={{ fontSize: '1.05rem', color: 'var(--mint-ink)' }}>
                Pass Verified &amp; Checked In
              </strong>
              <span className="sl-pill sl-pill-mint">CHECKED IN</span>
            </div>

            <div className="sl-pass-details-grid">
              <div>
                <span>Attendee</span>
                <strong>{verifiedPass.attendee_name}</strong>
              </div>
              <div>
                <span>Seats</span>
                <strong>
                  {verifiedPass.seat_labels.length > 0
                    ? verifiedPass.seat_labels.join(', ')
                    : `${verifiedPass.seats} seat(s)`}
                </strong>
              </div>
              <div>
                <span>Ticket Code</span>
                <strong style={{ fontFamily: 'monospace' }}>
                  {formatTicketCode(verifiedPass.ticket_code, verifiedPass.booking_id)}
                </strong>
              </div>
              <div>
                <span>Checked In At</span>
                <strong>{new Date(verifiedPass.checked_in_at).toLocaleTimeString()}</strong>
              </div>
            </div>

            <div className="sl-event-meta" style={{ marginTop: 10 }}>
              <span className="sl-meta-line">
                <CalendarIcon />
                {verifiedPass.event_name} • {new Date(verifiedPass.event_date).toLocaleString()}
              </span>
              <span className="sl-meta-line">
                <MapPinIcon />
                {[verifiedPass.event_venue || 'Venue TBA', verifiedPass.event_city]
                  .filter(Boolean)
                  .join(', ')}
              </span>
            </div>
          </div>
        )}
      </section>

      {history.length > 0 && (
        <section className="sl-card">
          <h3 style={{ margin: '0 0 8px' }}>Recent Gate Check-Ins ({history.length})</h3>
          {history.map((item) => (
            <div key={item.booking_id} className="sl-booking-item sl-row-between">
              <div>
                <strong>{item.attendee_name}</strong> — {item.event_name} (
                {item.seat_labels.length > 0 ? item.seat_labels.join(', ') : `${item.seats} seat(s)`})
                <div className="sl-mono">
                  {formatTicketCode(item.ticket_code, item.booking_id)} •{' '}
                  {new Date(item.checked_in_at).toLocaleString()}
                </div>
              </div>
              <span className="sl-pill sl-pill-mint">CHECKED IN</span>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
