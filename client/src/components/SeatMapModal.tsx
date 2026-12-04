import React, { useEffect, useState } from 'react';
import { ApiError, getEventSeats, placeHold } from '../api';
import { EventItem, HoldItem, SeatLayoutMode, SeatSlotItem } from '../types';
import { CalendarIcon, MapPinIcon, TicketIcon, formatInrPrice } from './Icons';
import { BusRouteTracker } from './BusRouteTracker';
import { EventCoverMedia } from './EventCoverMedia';
import { EventLiveStatusPanel } from './LiveStatusTracker';

interface SeatMapModalProps {
  eventId: string;
  currentUserId?: string;
  onEventUpdated?: (updated: EventItem) => void;
  onClose: () => void;
  onHoldPlaced: (hold: HoldItem, eventName: string) => void;
}

function groupBySectionAndRow(slots: SeatSlotItem[]): Array<{
  section: string;
  multiplier: number;
  unitPrice: number;
  rows: Array<{ row: string; seats: SeatSlotItem[] }>;
}> {
  const sectionMap = new Map<
    string,
    {
      section: string;
      multiplier: number;
      unitPrice: number;
      rowsMap: Map<string, SeatSlotItem[]>;
    }
  >();

  for (const slot of slots) {
    let sec = sectionMap.get(slot.section);
    if (!sec) {
      sec = {
        section: slot.section,
        multiplier: slot.multiplier,
        unitPrice: slot.price_inr,
        rowsMap: new Map(),
      };
      sectionMap.set(slot.section, sec);
    }
    const rowSeats = sec.rowsMap.get(slot.row) ?? [];
    rowSeats.push(slot);
    sec.rowsMap.set(slot.row, rowSeats);
  }

  return Array.from(sectionMap.values()).map((s) => ({
    section: s.section,
    multiplier: s.multiplier,
    unitPrice: s.unitPrice,
    rows: Array.from(s.rowsMap.entries()).map(([row, rowSeats]) => ({ row, seats: rowSeats })),
  }));
}

export function SeatMapModal({
  eventId,
  currentUserId,
  onEventUpdated,
  onClose,
  onHoldPlaced,
}: SeatMapModalProps) {
  const [event, setEvent] = useState<EventItem | null>(null);
  const [layoutMode, setLayoutMode] = useState<SeatLayoutMode>('concert');
  const [layoutTitle, setLayoutTitle] = useState<string>('Seat Map');
  const [seats, setSeats] = useState<SeatSlotItem[]>([]);
  const [activeDeck, setActiveDeck] = useState<'Lower Deck' | 'Upper Deck'>('Lower Deck');
  const [busTab, setBusTab] = useState<'seats' | 'route'>('seats');
  const [selected, setSelected] = useState<string[]>([]);
  const [boardingPoint, setBoardingPoint] = useState<string>('');
  const [droppingPoint, setDroppingPoint] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    getEventSeats(eventId)
      .then((res) => {
        if (!active) return;
        setEvent(res.event);
        setLayoutMode(res.layout_mode);
        setLayoutTitle(res.layout_title);
        setSeats(res.seats);
        setBoardingPoint(res.event.boarding_points?.[0] ?? '');
        setDroppingPoint(res.event.dropping_points?.[0] ?? '');
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : 'Failed to load seat map');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [eventId]);

  function toggleSeat(slot: SeatSlotItem) {
    if (slot.status !== 'AVAILABLE' || submitting) return;
    setSelected((prev) =>
      prev.includes(slot.label) ? prev.filter((l) => l !== slot.label) : [...prev, slot.label]
    );
  }

  async function handleLockSeats() {
    if (!event || selected.length === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      const travelPoints =
        layoutMode === 'bus'
          ? {
              boardingPoint: boardingPoint || undefined,
              droppingPoint: droppingPoint || undefined,
            }
          : undefined;
      const res = await placeHold(event.id, selected.length, selected, travelPoints);
      onHoldPlaced(res.hold, event.name);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to lock selected seats');
      try {
        const refreshed = await getEventSeats(event.id);
        setEvent(refreshed.event);
        setLayoutMode(refreshed.layout_mode);
        setLayoutTitle(refreshed.layout_title);
        setSeats(refreshed.seats);
        setSelected((prev) =>
          prev.filter((lbl) =>
            refreshed.seats.some((s) => s.label === lbl && s.status === 'AVAILABLE')
          )
        );
      } catch {
        // Ignore secondary refresh error
      }
    } finally {
      setSubmitting(false);
    }
  }

  const slotMap = new Map(seats.map((s) => [s.label, s]));
  const selectedSlots = selected
    .map((lbl) => slotMap.get(lbl))
    .filter((s): s is SeatSlotItem => Boolean(s));
  const selectedDisplayText = selectedSlots.map((s) => s.display_label).join(', ');
  const subtotal = selectedSlots.reduce((sum, s) => sum + s.price_inr, 0);
  const hasUpperDeck = layoutMode === 'bus' && seats.some((s) => s.deck === 'Upper Deck');

  function renderSeatButton(slot: SeatSlotItem, extraClass = '') {
    const isSelected = selected.includes(slot.label);
    const stateClass =
      slot.status === 'BOOKED'
        ? 'sl-seat-booked'
        : slot.status === 'HELD'
        ? 'sl-seat-held'
        : isSelected
        ? 'sl-seat-selected'
        : 'sl-seat-available';

    return (
      <button
        key={slot.label}
        type="button"
        className={`sl-seat-btn ${stateClass} ${extraClass}`}
        disabled={slot.status !== 'AVAILABLE' || submitting}
        onClick={() => toggleSeat(slot)}
        title={`${slot.display_label} • ${formatInrPrice(slot.price_inr)} • ${slot.status}`}
      >
        <span>{slot.label}</span>
        {layoutMode === 'bus' && slot.position_tag && (
          <small className="sl-seat-pos-tag">
            {slot.position_tag === 'Window' ? 'W' : slot.position_tag === 'Aisle' ? 'A' : 'M'}
          </small>
        )}
      </button>
    );
  }

  function renderCinemaLayout() {
    const sections = groupBySectionAndRow(seats);
    return (
      <div className="sl-layout-wrap">
        <div className="sl-cinema-screen-wrap">
          <div className="sl-cinema-screen-arc" />
          <div className="sl-cinema-screen-label">ALL EYES THIS WAY — CINEMA SCREEN</div>
        </div>

        {sections.map((sec) => {
          const isRecliner = sec.section === 'Recliner VIP';
          return (
            <div key={sec.section} className="sl-tier-section">
              <div className="sl-tier-header">
                <strong>{sec.section}</strong>
                <span>
                  {formatInrPrice(sec.unitPrice)} ({sec.multiplier.toFixed(1)}×)
                </span>
              </div>
              <div className="sl-seat-grid-scroll" style={{ maxHeight: 'none' }}>
                {sec.rows.map((r) => (
                  <div key={r.row} className="sl-seat-row">
                    <span className="sl-seat-row-label">{r.row}</span>
                    <div className="sl-cinema-row-blocks">
                      <div className="sl-cinema-block">
                        {r.seats
                          .slice(0, 3)
                          .map((s) => renderSeatButton(s, isRecliner ? 'sl-seat-recliner' : ''))}
                      </div>
                      <div className="sl-cinema-aisle" aria-hidden="true" />
                      <div className="sl-cinema-block">
                        {r.seats
                          .slice(3, 7)
                          .map((s) => renderSeatButton(s, isRecliner ? 'sl-seat-recliner' : ''))}
                      </div>
                      <div className="sl-cinema-aisle" aria-hidden="true" />
                      <div className="sl-cinema-block">
                        {r.seats
                          .slice(7, 10)
                          .map((s) => renderSeatButton(s, isRecliner ? 'sl-seat-recliner' : ''))}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  function renderBusLayout() {
    const deckSeats = seats.filter((s) => !s.deck || s.deck === activeDeck);
    const sections = groupBySectionAndRow(deckSeats);

    return (
      <div className="sl-layout-wrap">
        {hasUpperDeck && (
          <div className="sl-deck-tabs" role="tablist" aria-label="Bus decks">
            {(['Lower Deck', 'Upper Deck'] as const).map((deck) => (
              <button
                key={deck}
                type="button"
                role="tab"
                aria-selected={activeDeck === deck}
                className={`sl-nav-item ${activeDeck === deck ? 'sl-nav-item-active' : ''}`}
                onClick={() => setActiveDeck(deck)}
              >
                {deck}
              </button>
            ))}
          </div>
        )}

        <div className="sl-bus-chassis">
          <div className="sl-bus-front">
            <span className="sl-bus-door">ENTRY DOOR</span>
            <span className="sl-bus-windshield">WINDSHIELD</span>
            <span className="sl-bus-driver" title="Driver Cabin">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="9" />
                <circle cx="12" cy="12" r="2.5" />
                <path d="M3.5 10.5h6M14.5 10.5h6M12 14.5V21" />
              </svg>
              DRIVER
            </span>
          </div>

          <div className="sl-bus-deck-body">
            {sections.map((sec) =>
              sec.rows.map((r) => {
                const isBackBench = r.row.endsWith('-BENCH') || r.seats.length === 5;
                if (isBackBench) {
                  return (
                    <div key={r.row} className="sl-bus-bench-row">
                      {r.seats.map((s) => renderSeatButton(s, 'sl-seat-bus'))}
                    </div>
                  );
                }
                return (
                  <div key={r.row} className="sl-bus-row">
                    <div className="sl-bus-pair">
                      {r.seats.slice(0, 2).map((s) => renderSeatButton(s, 'sl-seat-bus'))}
                    </div>
                    <div className="sl-bus-aisle">AISLE</div>
                    <div className="sl-bus-pair">
                      {r.seats.slice(2, 4).map((s) => renderSeatButton(s, 'sl-seat-bus'))}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    );
  }

  function renderConcertLayout() {
    const sections = groupBySectionAndRow(seats);
    return (
      <div className="sl-layout-wrap">
        <div className="sl-concert-stage">MAIN STAGE &amp; SOUND DECK</div>
        {sections.map((sec) => {
          const isVip = sec.section.includes('VIP');
          const isGold = sec.section.includes('Gold');
          return (
            <div
              key={sec.section}
              className={`sl-tier-section ${
                isVip ? 'sl-zone-vip' : isGold ? 'sl-zone-gold' : 'sl-zone-general'
              }`}
            >
              <div className="sl-tier-header">
                <strong>{sec.section}</strong>
                <span>
                  {formatInrPrice(sec.unitPrice)} ({sec.multiplier.toFixed(1)}×)
                </span>
              </div>
              <div className="sl-arena-rows">
                {sec.rows.map((r) => (
                  <div key={r.row} className="sl-arena-row">
                    <div className="sl-arena-side">
                      {r.seats
                        .slice(0, Math.ceil(r.seats.length / 2))
                        .map((s) => renderSeatButton(s))}
                    </div>
                    <div className="sl-cinema-aisle" aria-hidden="true" />
                    <div className="sl-arena-side">
                      {r.seats
                        .slice(Math.ceil(r.seats.length / 2))
                        .map((s) => renderSeatButton(s))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  function renderWorkshopLayout() {
    const sections = groupBySectionAndRow(seats);
    return (
      <div className="sl-layout-wrap">
        <div className="sl-stage-bar">PODIUM / SPEAKER STAGE</div>
        <div className="sl-workshop-pods-grid">
          {sections.map((sec) => {
            const podSeats = sec.rows.flatMap((r) => r.seats);
            return (
              <div key={sec.section} className="sl-workshop-pod">
                <div className="sl-workshop-pod-title">{sec.section}</div>
                <div className="sl-workshop-pod-top">
                  {podSeats.slice(0, 2).map((s) => renderSeatButton(s))}
                </div>
                <div className="sl-workshop-table">DESK</div>
                <div className="sl-workshop-pod-bottom">
                  {podSeats.slice(2, 4).map((s) => renderSeatButton(s))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  function renderSportsLayout() {
    const sections = groupBySectionAndRow(seats);
    return (
      <div className="sl-layout-wrap">
        <div className="sl-sports-pitch">
          <span className="sl-sports-pitch-circle" />
          <span>ARENA PITCH / COURT</span>
        </div>
        {sections.map((sec) => (
          <div key={sec.section} className="sl-tier-section sl-stadium-stand">
            <div className="sl-tier-header">
              <strong>{sec.section}</strong>
              <span>
                {formatInrPrice(sec.unitPrice)} ({sec.multiplier.toFixed(1)}×)
              </span>
            </div>
            <div className="sl-stadium-rows">
              {sec.rows.map((r) => (
                <div key={r.row} className="sl-stadium-row">
                  {r.seats.map((s) => renderSeatButton(s))}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      className="sl-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        className="sl-wide-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="seat-map-title"
      >
        <div className="sl-google-modal-header">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <TicketIcon size={18} />
            <strong style={{ fontSize: '0.98rem' }} id="seat-map-title">
              {event ? event.name : 'Select Seats'}
            </strong>
            <span className="sl-pill sl-pill-purple">{layoutTitle}</span>
          </div>
          <button
            type="button"
            className="sl-modal-close"
            aria-label="Close seat map"
            disabled={submitting}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="sl-google-modal-body" style={{ padding: 22 }}>
          {loading ? (
            <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--muted)' }}>
              Loading live row-locked {layoutTitle} map...
            </div>
          ) : (
            <>
              {event && (
                <>
                  <div className="sl-seatmap-hero-banner">
                    <EventCoverMedia event={event} />
                    <div className="sl-seatmap-hero-overlay" />
                    <div className="sl-seatmap-hero-meta">
                      <span className="sl-pill sl-pill-cat">{event.category || 'Event'}</span>
                      {event.city && <span className="sl-pill sl-pill-city">{event.city}</span>}
                      <span className="sl-pill sl-pill-price">
                        {formatInrPrice(event.price_inr)}
                      </span>
                    </div>
                  </div>

                  <div className="sl-row-between" style={{ marginBottom: 10 }}>
                    <div
                      className="sl-event-meta"
                      style={{ marginTop: 0, flexDirection: 'row', gap: 14, flexWrap: 'wrap' }}
                    >
                      <span className="sl-meta-line">
                        <CalendarIcon />
                        {new Date(event.event_date).toLocaleString()}
                      </span>
                      <span className="sl-meta-line">
                        <MapPinIcon />
                        {[event.venue || 'Venue TBA', event.city].filter(Boolean).join(', ')}
                      </span>
                    </div>
                    <span className="sl-pill sl-pill-cat">
                      Base {formatInrPrice(event.price_inr)} / seat
                    </span>
                  </div>
                  <div style={{ marginBottom: 12 }}>
                    <EventLiveStatusPanel
                      event={event}
                      isOrganizer={Boolean(currentUserId && event.organizer_id === currentUserId)}
                      onEventUpdated={(updated) => {
                        setEvent(updated);
                        onEventUpdated?.(updated);
                      }}
                    />
                  </div>
                </>
              )}

              {error && <div className="sl-alert sl-alert-error">{error}</div>}

              {layoutMode === 'bus' &&
                event &&
                ((event.boarding_points && event.boarding_points.length > 0) ||
                  (event.dropping_points && event.dropping_points.length > 0)) && (
                  <div className="sl-travel-points-box">
                    <div className="sl-form-row-2">
                      <div className="sl-form-group" style={{ marginBottom: 0 }}>
                        <label htmlFor="seatmap-boarding">Boarding Point</label>
                        <select
                          id="seatmap-boarding"
                          value={boardingPoint}
                          disabled={submitting}
                          onChange={(e) => setBoardingPoint(e.target.value)}
                        >
                          {(event.boarding_points ?? []).map((pt) => (
                            <option key={pt} value={pt}>
                              {pt}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sl-form-group" style={{ marginBottom: 0 }}>
                        <label htmlFor="seatmap-dropping">Dropping Point</label>
                        <select
                          id="seatmap-dropping"
                          value={droppingPoint}
                          disabled={submitting}
                          onChange={(e) => setDroppingPoint(e.target.value)}
                        >
                          {(event.dropping_points ?? []).map((pt) => (
                            <option key={pt} value={pt}>
                              {pt}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                )}

              {layoutMode === 'bus' && (
                <div className="sl-bus-modal-tabs" style={{ marginBottom: 12 }}>
                  <button
                    type="button"
                    className={`sl-nav-item ${busTab === 'seats' ? 'sl-nav-item-active' : ''}`}
                    onClick={() => setBusTab('seats')}
                  >
                    2+2 Coach Seat Map
                  </button>
                  <button
                    type="button"
                    className={`sl-nav-item ${busTab === 'route' ? 'sl-nav-item-active' : ''}`}
                    onClick={() => setBusTab('route')}
                  >
                    Route Map &amp; Stops
                  </button>
                </div>
              )}

              {layoutMode === 'bus' && busTab === 'route' && event ? (
                <div style={{ marginBottom: 12 }}>
                  <BusRouteTracker
                    eventName={event.name}
                    city={event.city}
                    venue={event.venue}
                    eventDate={event.event_date}
                    liveStage={event.live_stage}
                    boardingPoint={boardingPoint || null}
                    droppingPoint={droppingPoint || null}
                  />
                </div>
              ) : (
                <>
                  <div className="sl-seat-legend">
                    <span>
                      <i className="sl-legend-dot sl-seat-available" /> Available
                    </span>
                    <span>
                      <i className="sl-legend-dot sl-seat-selected" /> Selected
                    </span>
                    <span>
                      <i className="sl-legend-dot sl-seat-held" /> Held
                    </span>
                    <span>
                      <i className="sl-legend-dot sl-seat-booked" /> Booked
                    </span>
                    {layoutMode === 'bus' && (
                      <span style={{ color: 'var(--navy)' }}>W = Window • A = Aisle</span>
                    )}
                  </div>

                  <div className="sl-seat-map-viewport">
                    {layoutMode === 'cinema' && renderCinemaLayout()}
                    {layoutMode === 'bus' && renderBusLayout()}
                    {layoutMode === 'concert' && renderConcertLayout()}
                    {layoutMode === 'workshop' && renderWorkshopLayout()}
                    {layoutMode === 'sports' && renderSportsLayout()}
                  </div>
                </>
              )}

              <div className="sl-seat-footer">
                <div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--muted)', fontWeight: 600 }}>
                    {selected.length === 0
                      ? 'Click emerald seats above to select'
                      : `Selected (${selected.length}): ${selectedDisplayText}`}
                  </div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--navy)' }}>
                    Subtotal:{' '}
                    {selected.length === 0
                      ? formatInrPrice(0)
                      : subtotal === 0
                      ? 'Free'
                      : `₹${subtotal.toLocaleString('en-IN')}`}
                  </div>
                </div>

                <div className="sl-actions">
                  <button
                    type="button"
                    className="sl-btn sl-btn-ghost"
                    disabled={submitting}
                    onClick={onClose}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="sl-btn sl-btn-primary"
                    disabled={selected.length === 0 || submitting}
                    onClick={() => void handleLockSeats()}
                  >
                    {submitting
                      ? 'Locking Seats...'
                      : `Lock ${selected.length || ''} Seat${selected.length === 1 ? '' : 's'}`}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
