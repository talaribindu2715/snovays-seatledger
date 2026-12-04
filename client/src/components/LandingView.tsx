import React, { useEffect, useState } from 'react';
import { listEvents } from '../api';
import { EventItem } from '../types';
import {
  ClockIcon,
  EventCategory,
  MapPinIcon,
  QrCodeIcon,
  SearchIcon,
  TicketIcon,
  resolveEventCategory,
} from './Icons';
import { EventCoverMedia } from './EventCoverMedia';

interface LandingViewProps {
  onNavigateAuth: (mode: 'login' | 'signup', bookEventId?: string) => void;
}

type LandingFilterKey =
  | 'All'
  | 'Concerts'
  | 'Cultural'
  | 'Workshops'
  | 'Sports'
  | 'Movies'
  | 'Bus / Travel';

const PRIMARY_FILTER_PILLS: Array<{ key: LandingFilterKey; icon: string; label: string }> = [
  { key: 'All', icon: '⚡', label: 'All Events' },
  { key: 'Concerts', icon: '🎵', label: 'Concerts' },
  { key: 'Cultural', icon: '🎭', label: 'Cultural' },
  { key: 'Workshops', icon: '💻', label: 'Workshops' },
  { key: 'Sports', icon: '🏆', label: 'Sports' },
];

const EXTRA_FILTER_PILLS: Array<{ key: LandingFilterKey; icon: string; label: string }> = [
  { key: 'Movies', icon: '🎬', label: 'Movies' },
  { key: 'Bus / Travel', icon: '🚌', label: 'Bus / Travel' },
];

function matchesLandingFilter(cat: EventCategory, filter: LandingFilterKey): boolean {
  if (filter === 'All') return true;
  if (filter === 'Cultural') return cat === 'Festivals' || cat === 'College Events';
  return cat === filter;
}

function formatDarkCardPrice(priceInr: number): string {
  if (!priceInr || priceInr <= 0) return 'Free Entry';
  return `₹${priceInr.toLocaleString('en-IN')} onwards`;
}

export function LandingView({ onNavigateAuth }: LandingViewProps) {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedFilter, setSelectedFilter] = useState<LandingFilterKey>('All');
  const [showMoreCats, setShowMoreCats] = useState(false);

  useEffect(() => {
    let active = true;
    listEvents()
      .then((res) => {
        if (active) setEvents(res.events);
      })
      .catch(() => {
        if (active) setEvents([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredEvents = events.filter((ev) => {
    const cat = resolveEventCategory(ev.category, ev.name, ev.description, ev.venue);
    const matchesCat = matchesLandingFilter(cat, selectedFilter);
    const q = search.trim().toLowerCase();
    const matchesQuery =
      !q ||
      ev.name.toLowerCase().includes(q) ||
      ev.venue.toLowerCase().includes(q) ||
      (ev.city || '').toLowerCase().includes(q) ||
      ev.description.toLowerCase().includes(q) ||
      cat.toLowerCase().includes(q);
    return matchesCat && matchesQuery;
  });

  function handleHeroSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    document.getElementById('popular-events')?.scrollIntoView({ behavior: 'smooth' });
  }

  function handleViewAllEvents() {
    setSelectedFilter('All');
    setSearch('');
    document.getElementById('popular-events')?.scrollIntoView({ behavior: 'smooth' });
  }

  return (
    <div className="sl-dark-landing">
      {/* Full-Bleed Dark Neon Concert Hero */}
      <section className="sl-dark-hero">
        {/* Right-side Atmospheric Concert Stage Visual */}
        <div className="sl-dark-stage-art" aria-hidden="true">
          <div className="sl-stage-beam sl-stage-beam-1" />
          <div className="sl-stage-beam sl-stage-beam-2" />
          <div className="sl-stage-beam sl-stage-beam-3" />
          <div className="sl-stage-orb sl-stage-orb-pink" />
          <div className="sl-stage-orb sl-stage-orb-violet" />
          <svg
            viewBox="0 0 800 320"
            preserveAspectRatio="none"
            className="sl-stage-crowd-svg"
          >
            <defs>
              <linearGradient id="crowdGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#1A1038" stopOpacity="0.9" />
                <stop offset="100%" stopColor="#080612" stopOpacity="1" />
              </linearGradient>
              <radialGradient id="stageCore" cx="68%" cy="48%" r="48%">
                <stop offset="0%" stopColor="#EC4899" stopOpacity="0.48" />
                <stop offset="48%" stopColor="#8B5CF6" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#080612" stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="800" height="320" fill="url(#stageCore)" />
            {/* Glowing Bokeh Stage Lights */}
            <circle cx="520" cy="86" r="6" fill="#FDE047" fillOpacity="0.85" />
            <circle cx="568" cy="70" r="8" fill="#EC4899" fillOpacity="0.85" />
            <circle cx="622" cy="82" r="5" fill="#A855F7" fillOpacity="0.9" />
            <circle cx="678" cy="66" r="7" fill="#38BDF8" fillOpacity="0.75" />
            <circle cx="496" cy="112" r="3.5" fill="#FFFFFF" fillOpacity="0.7" />
            <circle cx="645" cy="115" r="4" fill="#F472B6" fillOpacity="0.8" />
            {/* Concert Stage Truss Silhouette */}
            <rect x="440" y="34" width="320" height="8" rx="3" fill="#2E1065" fillOpacity="0.85" />
            <rect x="456" y="38" width="6" height="190" fill="#1E1B4B" fillOpacity="0.7" />
            <rect x="726" y="38" width="6" height="190" fill="#1E1B4B" fillOpacity="0.7" />
            {/* Crowd & Raised Hands Silhouette */}
            <path
              d="M0 320 L0 265 Q 35 250 65 268 T 135 255 Q 158 212 170 250 T 230 258 Q 252 204 268 248 T 335 245 Q 354 195 366 238 L374 205 L385 236 Q 415 242 436 210 L446 244 Q 478 240 492 198 L504 238 Q 534 226 556 188 L568 232 Q 600 220 620 185 L632 230 Q 664 218 684 186 L696 232 Q 730 224 754 196 L768 236 L800 225 L800 320 Z"
              fill="url(#crowdGrad)"
            />
          </svg>
        </div>
        <div className="sl-dark-stage-fade" aria-hidden="true" />

        <div className="sl-dark-hero-inner">
          <div className="sl-dark-pill-badge">
            <span style={{ color: '#FDE047' }}>✦</span>
            <span>Find Events. Book Moments.</span>
          </div>

          <h1 className="sl-dark-headline">
            <span className="sl-dark-headline-white">Experience the</span>
            <span className="sl-dark-headline-grad">Extraordinary</span>
          </h1>

          <p className="sl-dark-subtitle">
            Concerts, festivals, workshops &amp; more — all in one place. Book your tickets now and
            be part of something bigger.
          </p>

          <form className="sl-dark-search-wrap" onSubmit={handleHeroSearchSubmit}>
            <SearchIcon />
            <input
              id="landing-hero-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search for events... (e.g. Concert, Tech Fest)"
              aria-label="Search for events"
            />
            <button type="submit" className="sl-dark-search-btn">
              Search
            </button>
          </form>

          <div
            className="sl-dark-filter-row"
            role="group"
            aria-label="Filter Popular Events by category"
          >
            {PRIMARY_FILTER_PILLS.map((pill) => (
              <button
                key={pill.key}
                type="button"
                className={`sl-dark-cat-pill ${
                  selectedFilter === pill.key ? 'sl-dark-cat-pill-active' : ''
                }`}
                onClick={() => setSelectedFilter(pill.key)}
              >
                <span>{pill.icon}</span>
                <span>{pill.label}</span>
              </button>
            ))}

            {EXTRA_FILTER_PILLS.map((pill) => (
              <button
                key={pill.key}
                type="button"
                className={`sl-dark-cat-pill ${
                  selectedFilter === pill.key ? 'sl-dark-cat-pill-active' : ''
                }`}
                onClick={() => setSelectedFilter(pill.key)}
              >
                <span>{pill.icon}</span>
                <span>{pill.label}</span>
              </button>
            ))}

            <button
              type="button"
              className="sl-dark-cat-pill"
              onClick={() => setShowMoreCats((v) => !v)}
              aria-expanded={showMoreCats}
            >
              <span>More ⌄</span>
            </button>
          </div>

          {showMoreCats && (
            <div className="sl-dark-more-bar">
              <span>Live PostgreSQL Row-Locked Inventory:</span>
              <span className="sl-dark-stat-chip">{events.length} Live Events</span>
              <span className="sl-dark-stat-chip">
                {events.reduce((s, e) => s + e.available_seats, 0)} Open Seats
              </span>
              <button
                type="button"
                className="sl-dark-link-btn"
                onClick={() => onNavigateAuth('signup')}
              >
                Host an Event →
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Popular Events 4-Column Dark Card Grid */}
      <section id="popular-events" className="sl-dark-section" style={{ scrollMarginTop: 84 }}>
        <div id="events" />
        <div className="sl-dark-section-head">
          <div>
            <div className="sl-dark-accent-bar" />
            <h2 className="sl-dark-section-title">Popular Events</h2>
          </div>

          <button type="button" className="sl-dark-view-all" onClick={handleViewAllEvents}>
            View All Events →
          </button>
        </div>

        {loading ? (
          <div className="sl-dark-empty-card">Loading live EVENTRA showcase...</div>
        ) : filteredEvents.length === 0 ? (
          <div className="sl-dark-empty-card">
            {events.length === 0
              ? 'No events published yet. Sign up free to host the first event!'
              : 'No events match your current search or category.'}
          </div>
        ) : (
          <div className="sl-dark-events-grid">
            {filteredEvents.map((ev, index) => {
              const category = resolveEventCategory(ev.category, ev.name, ev.description, ev.venue);
              const evDate = new Date(ev.event_date);
              const monthLabel = Number.isNaN(evDate.getTime())
                ? 'SOON'
                : evDate.toLocaleString('en-US', { month: 'short' }).toUpperCase();
              const dayLabel = Number.isNaN(evDate.getTime())
                ? '--'
                : String(evDate.getDate()).padStart(2, '0');
              const soldOut = ev.available_seats <= 0;
              const isTrending =
                !soldOut &&
                (index < 4 ||
                  ev.confirmed_bookings > 0 ||
                  ev.available_seats <= Math.ceil(ev.capacity * 0.5));
              const locationText = [ev.venue || 'Venue TBA', ev.city].filter(Boolean).join(', ');

              return (
                <article
                  key={ev.id}
                  className="sl-dark-event-card"
                  onClick={() => onNavigateAuth('login', ev.id)}
                >
                  <div className="sl-dark-card-banner">
                    <EventCoverMedia event={ev} />
                    <div className="sl-dark-banner-overlay" />
                    <div className="sl-dark-banner-badges">
                      <span className="sl-dark-cat-tag">{category}</span>
                      {soldOut ? (
                        <span className="sl-dark-soldout-tag">Sold Out</span>
                      ) : isTrending ? (
                        <span className="sl-dark-trending-tag">🔥 Trending</span>
                      ) : null}
                    </div>
                  </div>

                  <div className="sl-dark-card-body">
                    <div className="sl-dark-date-col" aria-label={`Event date ${monthLabel} ${dayLabel}`}>
                      <span className="sl-dark-date-month">{monthLabel}</span>
                      <strong className="sl-dark-date-day">{dayLabel}</strong>
                    </div>

                    <div className="sl-dark-card-info">
                      <h3 className="sl-dark-card-title">{ev.name}</h3>
                      <p className="sl-dark-card-loc">
                        <MapPinIcon />
                        <span>{locationText}</span>
                      </p>

                      <div className="sl-dark-card-footer">
                        <div>
                          <div className="sl-dark-card-price">{formatDarkCardPrice(ev.price_inr)}</div>
                          <div className="sl-dark-card-seats">
                            {ev.available_seats} of {ev.capacity} seats left
                          </div>
                        </div>

                        <button
                          type="button"
                          className="sl-dark-circle-cta"
                          aria-label={`Book ${ev.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onNavigateAuth('login', ev.id);
                          }}
                        >
                          &gt;
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Dark Glass Architecture & How It Works Strip */}
      <section id="about-eventra" className="sl-dark-section" style={{ scrollMarginTop: 84 }}>
        <div id="how-it-works" />
        <div id="features" />
        <div className="sl-dark-section-head">
          <div>
            <div className="sl-dark-accent-bar" />
            <h2 className="sl-dark-section-title">How EVENTRA Works</h2>
          </div>
          <button
            type="button"
            className="sl-dark-view-all"
            onClick={() => onNavigateAuth('signup')}
          >
            Create Free Account →
          </button>
        </div>

        <div className="sl-dark-highlights-grid">
          <div className="sl-dark-highlight-card">
            <div className="sl-dark-hl-icon sl-dark-hl-purple">
              <TicketIcon size={20} />
            </div>
            <h3>1. Pick Seats on Live Venue Maps</h3>
            <p>
              Tailored layouts for Cinema Halls, 2+2 Sleeper Buses with live GPS tracking, Concert
              Arenas, Workshop Pods &amp; Sports Stadiums.
            </p>
          </div>

          <div className="sl-dark-highlight-card">
            <div className="sl-dark-hl-icon sl-dark-hl-pink">
              <ClockIcon size={20} />
            </div>
            <h3>2. PostgreSQL Row-Locked Holds</h3>
            <p>
              Every hold executes inside an atomic <code>SELECT ... FOR UPDATE</code> transaction with
              live TTL countdowns and zero-oversell guarantees.
            </p>
          </div>

          <div className="sl-dark-highlight-card">
            <div className="sl-dark-hl-icon sl-dark-hl-mint">
              <QrCodeIcon size={20} />
            </div>
            <h3>3. Instant QR Pass &amp; Gate Scan</h3>
            <p>
              Confirm with UPI/Card + add-ons, get email alerts + calendar `.ics` invites, transfer
              passes atomically, and verify <code>EVT-</code> passes at entry.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
