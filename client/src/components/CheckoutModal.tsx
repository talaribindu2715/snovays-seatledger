import React, { useState } from 'react';
import { getAddonsForEvent } from '../addons';
import { ApiError, confirmHold } from '../api';
import { BookingItem, HoldItem } from '../types';
import { CalendarIcon, MapPinIcon, ShieldCheckIcon, formatInrPrice } from './Icons';

interface CheckoutModalProps {
  hold: HoldItem;
  idempotencyKey: string;
  onClose: () => void;
  onConfirmed: (booking: BookingItem, hold: HoldItem) => void;
}

export function CheckoutModal({
  hold,
  idempotencyKey,
  onClose,
  onConfirmed,
}: CheckoutModalProps) {
  const unitPrice = hold.event_price_inr ?? 0;
  const ticketSubtotal =
    typeof hold.computed_subtotal_inr === 'number'
      ? hold.computed_subtotal_inr
      : unitPrice * hold.seats;

  const availableAddons = getAddonsForEvent(
    hold.event_category,
    hold.event_name,
    hold.event_venue
  );

  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState('');
  const [promoFeedback, setPromoFeedback] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'CARD' | 'NETBANKING'>('UPI');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedAddons = availableAddons.filter((a) => selectedAddonIds.includes(a.id));
  const addonsTotal = selectedAddons.reduce((sum, a) => sum + a.price_inr, 0);
  const subtotal = ticketSubtotal + addonsTotal;

  let discount = 0;
  if (appliedPromo === 'WELCOME100') {
    discount = Math.min(subtotal, 100);
  } else if (appliedPromo === 'STUDENT20') {
    discount = Math.round(subtotal * 0.2);
  }
  const totalPayable = Math.max(0, subtotal - discount);

  function toggleAddon(addonId: string) {
    if (submitting) return;
    setSelectedAddonIds((prev) =>
      prev.includes(addonId) ? prev.filter((id) => id !== addonId) : [...prev, addonId]
    );
  }

  function handleApplyPromo() {
    const code = promoInput.trim().toUpperCase();
    setError(null);
    if (!code) {
      setAppliedPromo('');
      setPromoFeedback(null);
      return;
    }
    if (code === 'WELCOME100' || code === 'STUDENT20') {
      setAppliedPromo(code);
      setPromoFeedback(
        code === 'WELCOME100' ? 'WELCOME100 applied (₹100 off)' : 'STUDENT20 applied (20% off)'
      );
    } else {
      setAppliedPromo('');
      setPromoFeedback('Invalid code. Try WELCOME100 or STUDENT20.');
    }
  }

  async function handleConfirmAndPay() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await confirmHold(hold.id, idempotencyKey, {
        promoCode: appliedPromo || undefined,
        paymentMethod: totalPayable === 0 ? 'FREE' : paymentMethod,
        addonIds: selectedAddonIds,
        boardingPoint: hold.boarding_point ?? undefined,
        droppingPoint: hold.dropping_point ?? undefined,
      });
      onConfirmed(res.booking, res.hold);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Checkout confirmation failed');
    } finally {
      setSubmitting(false);
    }
  }

  const seatList =
    hold.seat_display_labels && hold.seat_display_labels.length > 0
      ? hold.seat_display_labels
      : hold.seat_labels && hold.seat_labels.length > 0
      ? hold.seat_labels
      : [`${hold.seats} seat(s)`];

  return (
    <div
      className="sl-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        className="sl-google-modal"
        style={{ maxWidth: 480 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="checkout-modal-title"
      >
        <div className="sl-google-modal-header">
          <strong id="checkout-modal-title">Checkout &amp; Fare Summary</strong>
          <button
            type="button"
            className="sl-modal-close"
            aria-label="Close checkout"
            disabled={submitting}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="sl-google-modal-body">
          <div style={{ marginBottom: 14 }}>
            <h3 style={{ margin: '0 0 6px' }}>{hold.event_name}</h3>
            <div className="sl-event-meta" style={{ marginTop: 0 }}>
              <span className="sl-meta-line">
                <CalendarIcon />
                {new Date(hold.event_date).toLocaleString()}
              </span>
              <span className="sl-meta-line">
                <MapPinIcon />
                {[hold.event_venue || 'Venue TBA', hold.event_city].filter(Boolean).join(', ')}
              </span>
            </div>
            <div className="sl-actions" style={{ marginTop: 10 }}>
              {seatList.map((lbl) => (
                <span key={lbl} className="sl-pill sl-pill-purple">
                  {lbl}
                </span>
              ))}
            </div>
            {(hold.boarding_point || hold.dropping_point) && (
              <div className="sl-checkout-route">
                {hold.boarding_point && (
                  <span>
                    <strong>Boarding:</strong> {hold.boarding_point}
                  </span>
                )}
                {hold.dropping_point && (
                  <span>
                    <strong>Dropping:</strong> {hold.dropping_point}
                  </span>
                )}
              </div>
            )}
          </div>

          {error && <div className="sl-alert sl-alert-error">{error}</div>}

          {availableAddons.length > 0 && (
            <div className="sl-form-group" style={{ marginBottom: 14 }}>
              <label>Optional Event Add-Ons</label>
              <div className="sl-addons-list">
                {availableAddons.map((addon) => {
                  const active = selectedAddonIds.includes(addon.id);
                  return (
                    <button
                      key={addon.id}
                      type="button"
                      className={`sl-addon-card ${active ? 'sl-addon-card-active' : ''}`}
                      disabled={submitting}
                      onClick={() => toggleAddon(addon.id)}
                    >
                      <div style={{ textAlign: 'left' }}>
                        <strong>{addon.name}</strong>
                        <span>{addon.description}</span>
                      </div>
                      <span className="sl-addon-price">
                        {active ? 'Added • ' : '+ '}₹{addon.price_inr}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="sl-fare-box">
            <div className="sl-fare-row">
              <span>
                Tickets ({formatInrPrice(unitPrice)} × {hold.seats})
              </span>
              <strong>
                {ticketSubtotal === 0 ? 'Free' : `₹${ticketSubtotal.toLocaleString('en-IN')}`}
              </strong>
            </div>
            {addonsTotal > 0 && (
              <div className="sl-fare-row">
                <span>Add-Ons ({selectedAddons.length})</span>
                <strong>+₹{addonsTotal.toLocaleString('en-IN')}</strong>
              </div>
            )}
            {discount > 0 && (
              <div className="sl-fare-row" style={{ color: 'var(--mint-ink)' }}>
                <span>Promo ({appliedPromo})</span>
                <strong>-₹{discount.toLocaleString('en-IN')}</strong>
              </div>
            )}
            <div className="sl-fare-row sl-fare-total">
              <span>Total Payable</span>
              <strong>{totalPayable === 0 ? 'Free' : `₹${totalPayable.toLocaleString('en-IN')}`}</strong>
            </div>
          </div>

          {subtotal > 0 && (
            <div className="sl-form-group" style={{ marginTop: 14 }}>
              <label htmlFor="checkout-promo">Promo Code (optional)</label>
              <div className="sl-actions">
                <input
                  id="checkout-promo"
                  type="text"
                  value={promoInput}
                  onChange={(e) => setPromoInput(e.target.value)}
                  placeholder="WELCOME100 or STUDENT20"
                  style={{ flex: 1 }}
                  disabled={submitting}
                />
                <button
                  type="button"
                  className="sl-btn sl-btn-ghost"
                  onClick={handleApplyPromo}
                  disabled={submitting}
                >
                  Apply
                </button>
              </div>
              {promoFeedback && (
                <span
                  className="sl-hint"
                  style={{ color: appliedPromo ? 'var(--mint-ink)' : '#fb7185', fontWeight: 600 }}
                >
                  {promoFeedback}
                </span>
              )}
            </div>
          )}

          <div className="sl-form-group" style={{ marginTop: 14 }}>
            <label>Payment Method</label>
            {totalPayable === 0 ? (
              <div className="sl-pill sl-pill-mint" style={{ padding: '8px 12px' }}>
                Free Pass — No Payment Required
              </div>
            ) : (
              <div className="sl-pay-methods">
                {(['UPI', 'CARD', 'NETBANKING'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`sl-pay-chip ${paymentMethod === m ? 'sl-pay-chip-active' : ''}`}
                    onClick={() => setPaymentMethod(m)}
                    disabled={submitting}
                  >
                    {m === 'CARD' ? 'Debit / Credit Card' : m === 'NETBANKING' ? 'NetBanking' : 'UPI'}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="sl-mono" style={{ marginBottom: 14 }}>
            Idempotency-Key: {idempotencyKey}
          </div>

          <button
            type="button"
            className="sl-btn sl-btn-primary"
            style={{ width: '100%' }}
            disabled={submitting}
            onClick={() => void handleConfirmAndPay()}
          >
            <ShieldCheckIcon size={17} />
            <span>
              {submitting
                ? 'Confirming Pass...'
                : totalPayable === 0
                ? 'Confirm Free Pass'
                : `Pay ₹${totalPayable.toLocaleString('en-IN')} & Confirm Ticket`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
