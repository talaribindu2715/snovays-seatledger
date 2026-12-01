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
    <div className="card" style={{ maxWidth: 560 }}>
      <h2>Create Limited-Capacity Event</h2>
      <p className="muted">
        Set a fixed seat capacity. All holds and bookings are strictly enforced against this
        capacity using PostgreSQL row-level locks.
      </p>

      {error && <div className="alert alert-error">{error}</div>}

      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label htmlFor="ev-name">Event Name</label>
          <input
            id="ev-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Distributed Systems Live Workshop"
          />
        </div>

        <div className="form-group">
          <label htmlFor="ev-venue">Venue</label>
          <input
            id="ev-venue"
            type="text"
            value={venue}
            onChange={(e) => setVenue(e.target.value)}
            placeholder="Auditorium Hall B"
          />
        </div>

        <div className="form-group">
          <label htmlFor="ev-date">Date & Time</label>
          <input
            id="ev-date"
            type="datetime-local"
            required
            value={eventDate}
            onChange={(e) => setEventDate(e.target.value)}
          />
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
        </div>

        <div className="form-group">
          <label htmlFor="ev-desc">Description</label>
          <textarea
            id="ev-desc"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional event details..."
          />
        </div>

        <button className="btn btn-primary" type="submit" disabled={submitting}>
          {submitting ? 'Creating...' : 'Create Event'}
        </button>
      </form>
    </div>
  );
}
