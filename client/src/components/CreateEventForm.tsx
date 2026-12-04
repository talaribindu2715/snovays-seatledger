import React, { useState } from 'react';
import { ApiError, createEvent } from '../api';
import { EventItem } from '../types';
import { EVENT_CATEGORIES, EventraLogo, getLayoutBadgeLabel } from './Icons';
import { COVER_IMAGE_PRESETS } from '../eventCovers';
import { EventCoverMedia } from './EventCoverMedia';

interface CreateEventFormProps {
  onCreated: (event: EventItem) => void;
}

function defaultEventDateValue(): string {
  const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  return d.toISOString().slice(0, 16);
}

const CAPACITY_PRESETS = [10, 25, 50, 100];
const PRICE_PRESETS = [0, 299, 499, 999];

export function CreateEventForm({ onCreated }: CreateEventFormProps) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>('Concerts');
  const [priceInr, setPriceInr] = useState('499');
  const [city, setCity] = useState('');
  const [venue, setVenue] = useState('');
  const [description, setDescription] = useState('');
  const [eventDate, setEventDate] = useState(defaultEventDateValue);
  const [capacity, setCapacity] = useState('25');
  const [imageUrl, setImageUrl] = useState('');
  const [boardingPointsText, setBoardingPointsText] = useState(
    'Gachibowli Hub — 10:00 PM, KPHB Metro — 10:30 PM, LB Nagar — 11:00 PM'
  );
  const [droppingPointsText, setDroppingPointsText] = useState(
    'Electronic City — 06:00 AM, Majestic Terminal — 06:30 AM'
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    const parsedBoarding =
      category === 'Bus / Travel'
        ? boardingPointsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
    const parsedDropping =
      category === 'Bus / Travel'
        ? droppingPointsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;

    try {
      const res = await createEvent({
        name,
        category,
        price_inr: Math.max(0, Number.parseInt(priceInr, 10) || 0),
        city,
        venue,
        description,
        event_date: new Date(eventDate).toISOString(),
        capacity: Number.parseInt(capacity, 10),
        image_url: imageUrl.trim() || undefined,
        boarding_points: parsedBoarding,
        dropping_points: parsedDropping,
      });
      setName('');
      setCategory('Concerts');
      setPriceInr('499');
      setCity('');
      setVenue('');
      setDescription('');
      setCapacity('25');
      setImageUrl('');
      onCreated(res.event);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create event');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ maxWidth: 620, margin: '0 auto' }}>
      <div className="sl-auth-card">
        <div className="sl-auth-top">
          <div>
            <EventraLogo light showTagline />
          </div>
          <div className="sl-hero-eyebrow" style={{ marginTop: 14, marginBottom: 8 }}>
            <span>EVENTRA • Home / Host an Event</span>
          </div>
          <h2 style={{ margin: '4px 0 0' }}>Host an Event</h2>
          <p style={{ margin: '6px 0 0', color: 'rgba(255,255,255,0.88)', fontSize: '0.9rem' }}>
            Publish a limited-capacity event on EVENTRA. All holds and confirmations run inside PostgreSQL row-locked transactions with zero oversell.
          </p>
        </div>

        <div className="sl-auth-body">
          {error && <div className="sl-alert sl-alert-error">{error}</div>}

          <form onSubmit={handleSubmit}>
            <div className="sl-form-group">
              <label htmlFor="ev-name">Event Title</label>
              <input
                id="ev-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Indie Symphony Concert, Systems Workshop, or Campus Fest"
              />
              <span className="sl-hint">
                Keywords like Concert, Workshop, Campus, Festival, or Sports auto-style your card artwork.
              </span>
            </div>

            <div className="sl-form-row-2">
              <div className="sl-form-group">
                <label htmlFor="ev-category">Category</label>
                <select
                  id="ev-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {EVENT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                <div style={{ marginTop: 6 }}>
                  <span className="sl-pill sl-pill-purple">
                    Seat Layout: {getLayoutBadgeLabel(category).label}
                  </span>
                </div>
              </div>

              <div className="sl-form-group">
                <label htmlFor="ev-price">Ticket Price (₹, 0 = Free)</label>
                <input
                  id="ev-price"
                  type="number"
                  min={0}
                  required
                  value={priceInr}
                  onChange={(e) => setPriceInr(e.target.value)}
                />
                <div className="sl-actions" style={{ marginTop: 6 }}>
                  {PRICE_PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      className="sl-btn sl-btn-ghost"
                      style={{ padding: '3px 9px', fontSize: '0.74rem' }}
                      onClick={() => setPriceInr(String(p))}
                    >
                      {p === 0 ? 'Free' : `₹${p}`}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="sl-form-row-2">
              <div className="sl-form-group">
                <label htmlFor="ev-city">City</label>
                <input
                  id="ev-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Bengaluru, Hyderabad"
                />
              </div>

              <div className="sl-form-group">
                <label htmlFor="ev-venue">Venue</label>
                <input
                  id="ev-venue"
                  type="text"
                  value={venue}
                  onChange={(e) => setVenue(e.target.value)}
                  placeholder="e.g. Grand Auditorium, Hall B"
                />
              </div>
            </div>

            <div className="sl-form-group">
              <label htmlFor="ev-date">Date &amp; Time</label>
              <input
                id="ev-date"
                type="datetime-local"
                required
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
              />
            </div>

            <div className="sl-form-group">
              <label htmlFor="ev-capacity">Total Seat Capacity</label>
              <input
                id="ev-capacity"
                type="number"
                min={1}
                required
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
              />
              <div className="sl-actions" style={{ marginTop: 8 }}>
                {CAPACITY_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className="sl-btn sl-btn-ghost"
                    style={{ padding: '5px 11px', fontSize: '0.78rem' }}
                    onClick={() => setCapacity(String(preset))}
                  >
                    {preset} seats
                  </button>
                ))}
              </div>
              <span className="sl-hint">
                Fixed capacity limit enforced at the database layer.
              </span>
            </div>

            <div className="sl-form-group">
              <label htmlFor="ev-desc">Description</label>
              <textarea
                id="ev-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Share highlights, entry instructions, or seating notes..."
              />
            </div>

            <div className="sl-form-group">
              <div className="sl-row-between" style={{ marginBottom: 6 }}>
                <label htmlFor="ev-image-url" style={{ marginBottom: 0 }}>
                  Cover Image URL (Optional)
                </label>
                {imageUrl && (
                  <button
                    type="button"
                    className="sl-btn sl-btn-ghost"
                    style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                    onClick={() => setImageUrl('')}
                  >
                    Use Auto-Match Cover
                  </button>
                )}
              </div>
              <input
                id="ev-image-url"
                type="url"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="Leave blank for smart category cover or paste https://..."
              />
              <div className="sl-cover-preset-grid" style={{ marginTop: 10 }}>
                {COVER_IMAGE_PRESETS.map((preset) => {
                  const active = imageUrl.trim() === preset.url;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`sl-cover-preset-btn ${active ? 'active' : ''}`}
                      onClick={() => setImageUrl(preset.url)}
                      title={`Use ${preset.label} cover`}
                    >
                      <img src={preset.url} alt={preset.label} loading="lazy" />
                      <span>{preset.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="sl-cover-preview-card" style={{ marginTop: 10 }}>
                <EventCoverMedia
                  event={{
                    name: name || `${category} Event Preview`,
                    category,
                    venue,
                    description,
                    image_url: imageUrl.trim() || undefined,
                  }}
                />
                <div className="sl-cover-preview-label">
                  <span className="sl-pill sl-pill-cat">{category}</span>
                  <span>{imageUrl.trim() ? 'Custom Cover Preview' : 'Smart Auto-Matched Cover'}</span>
                </div>
              </div>
            </div>

            {category === 'Bus / Travel' && (
              <div className="sl-form-row-2">
                <div className="sl-form-group">
                  <label htmlFor="ev-boarding">Boarding Points (comma-separated)</label>
                  <input
                    id="ev-boarding"
                    type="text"
                    value={boardingPointsText}
                    onChange={(e) => setBoardingPointsText(e.target.value)}
                  />
                </div>
                <div className="sl-form-group">
                  <label htmlFor="ev-dropping">Dropping Points (comma-separated)</label>
                  <input
                    id="ev-dropping"
                    type="text"
                    value={droppingPointsText}
                    onChange={(e) => setDroppingPointsText(e.target.value)}
                  />
                </div>
              </div>
            )}

            <button
              className="sl-btn sl-btn-primary"
              type="submit"
              disabled={submitting}
              style={{ width: '100%' }}
            >
              {submitting ? 'Publishing...' : 'Publish Event'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
