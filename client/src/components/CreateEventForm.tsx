import React, { useState } from 'react';
import { ApiError, createEvent } from '../api';
import { EventItem } from '../types';

interface CreateEventFormProps {
  onCreated: (event: EventItem) => void;
}

function defaultEventDateValue(): string {
  const d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  return d.toISOString().slice(0, 16);
}

const CAPACITY_PRESETS = [10, 25, 50, 100];

export function CreateEventForm({ onCreated }: CreateEventFormProps) {
  const [name, setName] = useState('');
  const [venue, setVenue] = useState('');
  const [description, setDescription] = useState('');
  const [eventDate, setEventDate] = useState(defaultEventDateValue);
  const [capacity, setCapacity] = useState('25');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await createEvent({
        name,
        venue,
        description,
        event_date: new Date(eventDate).toISOString(),
        capacity: Number.parseInt(capacity, 10),
      });
      setName('');
      setVenue('');
      setDescription('');
      setCapacity('25');
      onCreated(res.event);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create event');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ maxWidth: 620, margin: '0 auto' }}>
      <div className="card auth-card">
        <div className="auth-hero">
          <h2 style={{ margin: '0 0 4px', color: '#fff' }}>Publish a Limited-Capacity Event</h2>
          <p className="hero-subtitle">
            Every seat is backed by PostgreSQL row locks (<code>FOR UPDATE</code>) so popular rushes
            never oversell.
          </p>
        </div>

        <div className="auth-body">
          {error && (
            <div className="alert alert-error">
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label htmlFor="ev-name">Event Name</label>
              <input
                id="ev-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Midnight Express Bus #42 or Indie Rock Live"
              />
              <span className="field-hint">
                Give attendees a clear name they can recognize in the live event feed.
              </span>
            </div>

            <div className="form-group">
              <label htmlFor="ev-venue">Venue / Route</label>
              <input
                id="ev-venue"
                type="text"
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                placeholder="e.g. Auditorium Hall B or Bengaluru -> Hyderabad"
              />
              <span className="field-hint">Optional location, stage, or departure terminal.</span>
            </div>

            <div className="form-group">
              <label htmlFor="ev-date">Date &amp; Time</label>
              <input
                id="ev-date"
                type="datetime-local"
                required
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
              />
              <span className="field-hint">Stored in UTC and shown in each user&apos;s local timezone.</span>
            </div>

            <div className="form-group">
              <label htmlFor="ev-capacity">Total Seat Capacity</label>
              <input
                id="ev-capacity"
                type="number"
                min={1}
                required
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
              />
              <div className="preset-row">
                {CAPACITY_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className="preset-btn"
                    onClick={() => setCapacity(String(preset))}
                  >
                    {preset} seats
                  </button>
                ))}
              </div>
              <span className="field-hint">
                Fixed upper limit (<code>active_holds + confirmed_bookings &lt;= capacity</code>).
              </span>
            </div>

            <div className="form-group">
              <label htmlFor="ev-desc">Description</label>
              <textarea
                id="ev-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Boarding gate, seating notes, or workshop prerequisites..."
              />
            </div>

            <button className="btn btn-primary" type="submit" disabled={submitting} style={{ width: '100%' }}>
              {submitting ? 'Publishing Event...' : 'Publish Event'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
