import React from 'react';

export type EventCategory =
  | 'Movies'
  | 'Bus / Travel'
  | 'Concerts'
  | 'Workshops'
  | 'College Events'
  | 'Festivals'
  | 'Sports';

export const EVENT_CATEGORIES: EventCategory[] = [
  'Movies',
  'Bus / Travel',
  'Concerts',
  'Workshops',
  'College Events',
  'Festivals',
  'Sports',
];

const CATEGORY_ALIASES: Record<string, EventCategory> = {
  movies: 'Movies',
  movie: 'Movies',
  theatre: 'Movies',
  theater: 'Movies',
  'bus / travel': 'Bus / Travel',
  bus: 'Bus / Travel',
  travel: 'Bus / Travel',
  concerts: 'Concerts',
  concert: 'Concerts',
  workshops: 'Workshops',
  workshop: 'Workshops',
  'college events': 'College Events',
  'college fest': 'College Events',
  festivals: 'Festivals',
  festival: 'Festivals',
  sports: 'Sports',
  sport: 'Sports',
};

export function resolveEventCategory(
  category: string | undefined,
  name: string,
  description: string,
  venue: string
): EventCategory {
  if (category) {
    const mapped = CATEGORY_ALIASES[category.trim().toLowerCase()];
    if (mapped) return mapped;
  }
  return inferEventCategory(name, description, venue);
}

export function getLayoutBadgeLabel(category: string): {
  mode: 'cinema' | 'bus' | 'concert' | 'workshop' | 'sports';
  label: string;
} {
  const c = category.trim().toLowerCase();
  if (c === 'movies' || c === 'theatre') return { mode: 'cinema', label: 'Cinema Hall' };
  if (c === 'bus / travel' || c === 'travel' || c === 'bus')
    return { mode: 'bus', label: '2+2 Bus Coach' };
  if (c === 'workshops' || c === 'college events' || c === 'workshop' || c === 'college fest')
    return { mode: 'workshop', label: 'Workshop Pods' };
  if (c === 'sports') return { mode: 'sports', label: 'Stadium Pavilion' };
  return { mode: 'concert', label: 'Concert Arena' };
}

export function formatInrPrice(priceInr: number | undefined): string {
  if (!priceInr || priceInr <= 0) return 'Free';
  return `₹${priceInr.toLocaleString('en-IN')}`;
}

export function formatTicketCode(
  ticketCode: string | null | undefined,
  bookingId?: string
): string {
  const raw = (ticketCode || (bookingId ? bookingId.slice(0, 8) : '')).trim().toUpperCase();
  if (!raw) return '';
  return raw.startsWith('EVT-') ? raw : `EVT-${raw}`;
}

export function inferEventCategory(name: string, description: string, venue: string): EventCategory {
  const text = `${name} ${description} ${venue}`.toLowerCase();
  if (/(movie|cinema|theatre|theater|imax|film|screen|multiplex|showtime)/.test(text)) {
    return 'Movies';
  }
  if (/(bus|travel|coach|sleeper|volvo|express|shuttle|tour|trip|yatra)/.test(text)) {
    return 'Bus / Travel';
  }
  if (/(workshop|bootcamp|seminar|lab|conference|class|training|coding|system|tech)/.test(text)) {
    return 'Workshops';
  }
  if (/(college|campus|university|alumni|orientation|club|hackathon)/.test(text)) {
    return 'College Events';
  }
  if (/(fest|festival|carnival|midnight|gala|mela|fair|celebration)/.test(text)) {
    return 'Festivals';
  }
  if (/(sport|match|run|marathon|cup|tournament|cricket|football|stadium|derby)/.test(text)) {
    return 'Sports';
  }
  return 'Concerts';
}

export function EventraLogo({
  light = false,
  showTagline = false,
  neon = false,
}: {
  light?: boolean;
  showTagline?: boolean;
  neon?: boolean;
}) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 11 }}>
      <svg
        width="38"
        height="38"
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="eventra-badge-ticket" x1="7" y1="9" x2="33" y2="31" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={neon ? '#8B5CF6' : '#6C3BDF'} />
            <stop offset="100%" stopColor={neon ? '#EC4899' : '#8B4DFF'} />
          </linearGradient>
        </defs>
        <rect
          width="40"
          height="40"
          rx="11"
          fill={
            neon
              ? 'rgba(139, 92, 246, 0.16)'
              : light
                ? 'rgba(255,255,255,0.14)'
                : '#20243A'
          }
          stroke={neon ? 'rgba(168, 85, 247, 0.45)' : 'none'}
        />
        <path
          d="M10.5 9H29.5C31.433 9 33 10.567 33 12.5V17.5C31.6193 17.5 30.5 18.6193 30.5 20C30.5 21.3807 31.6193 22.5 33 22.5V27.5C33 29.433 31.433 31 29.5 31H10.5C8.567 31 7 29.433 7 27.5V22.5C8.38071 22.5 9.5 21.3807 9.5 20C9.5 18.6193 8.38071 17.5 7 17.5V12.5C7 10.567 8.567 9 10.5 9Z"
          fill="url(#eventra-badge-ticket)"
        />
        {neon ? (
          <>
            <path
              d="M18.2 14.2L19.5 17.1L22.6 17.5L20.3 19.6L20.9 22.7L18.2 21.2L15.5 22.7L16.1 19.6L13.8 17.5L16.9 17.1L18.2 14.2Z"
              fill="#FFFFFF"
            />
            <line
              x1="25.5"
              y1="12"
              x2="25.5"
              y2="28"
              stroke="#FFFFFF"
              strokeOpacity="0.45"
              strokeWidth="1.5"
              strokeDasharray="2 2.4"
              strokeLinecap="round"
            />
            <circle cx="28.7" cy="16.2" r="1.65" fill="#FDE047" />
            <circle cx="28.7" cy="23.8" r="1.65" fill="#16C79A" />
          </>
        ) : (
          <>
            <rect x="12.5" y="13.5" width="3" height="13" rx="1.2" fill="#FFFFFF" />
            <rect x="12.5" y="13.5" width="9.5" height="2.8" rx="1.2" fill="#FFFFFF" />
            <rect x="12.5" y="18.6" width="7.8" height="2.8" rx="1.2" fill="#FFB547" />
            <rect x="12.5" y="23.7" width="9.5" height="2.8" rx="1.2" fill="#FFFFFF" />
            <line
              x1="25"
              y1="12"
              x2="25"
              y2="28"
              stroke="#FFFFFF"
              strokeOpacity="0.4"
              strokeWidth="1.5"
              strokeDasharray="2 2.4"
              strokeLinecap="round"
            />
            <circle cx="28.4" cy="16" r="1.75" fill="#16C79A" />
            <circle cx="28.4" cy="24" r="1.75" fill="#FF5B6E" />
          </>
        )}
      </svg>
      <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.08 }}>
        <span
          style={{
            fontFamily: "'Plus Jakarta Sans', Inter, sans-serif",
            fontWeight: 800,
            fontSize: '1.22rem',
            letterSpacing: '0.02em',
            color: neon || light ? '#FFFFFF' : '#20243A',
          }}
        >
          EVEN
          <span style={{ color: neon ? '#A855F7' : light ? '#FFB547' : '#6C3BDF' }}>TRA</span>
        </span>
        {showTagline && (
          <span
            style={{
              fontSize: '0.68rem',
              fontWeight: 600,
              letterSpacing: '0.02em',
              color: neon
                ? 'rgba(226, 232, 240, 0.7)'
                : light
                  ? 'rgba(255,255,255,0.8)'
                  : '#646982',
              marginTop: 2,
            }}
          >
            Find Events. Book Moments.
          </span>
        )}
      </span>
    </span>
  );
}

const COVER_PALETTES: Record<EventCategory, { bg1: string; bg2: string; accent: string }> = {
  Movies: { bg1: '#1E1B4B', bg2: '#7C3AED', accent: '#F59E0B' },
  'Bus / Travel': { bg1: '#1E3A8A', bg2: '#0EA5E9', accent: '#FFB547' },
  Concerts: { bg1: '#20243A', bg2: '#6C3BDF', accent: '#FF5B6E' },
  Workshops: { bg1: '#20243A', bg2: '#3B82F6', accent: '#16C79A' },
  'College Events': { bg1: '#4C1D95', bg2: '#6C3BDF', accent: '#FFB547' },
  Festivals: { bg1: '#881337', bg2: '#FF5B6E', accent: '#FFB547' },
  Sports: { bg1: '#064E3B', bg2: '#16C79A', accent: '#FFB547' },
};

export function EventCoverArtwork({ category }: { category: EventCategory }) {
  const pal = COVER_PALETTES[category];
  return (
    <svg
      viewBox="0 0 400 160"
      preserveAspectRatio="xMidYMid slice"
      style={{ width: '100%', height: '100%', display: 'block' }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`grad-${category.replace(/[^a-zA-Z0-9]/g, '')}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={pal.bg1} />
          <stop offset="100%" stopColor={pal.bg2} />
        </linearGradient>
      </defs>
      <rect width="400" height="160" fill={`url(#grad-${category.replace(/[^a-zA-Z0-9]/g, '')})`} />
      <circle cx="340" cy="30" r="68" fill={pal.accent} fillOpacity="0.22" />
      <circle cx="60" cy="135" r="56" fill="#FFFFFF" fillOpacity="0.08" />

      {category === 'Movies' && (
        <g stroke="#FFFFFF" strokeOpacity="0.34" strokeWidth="2.5" fill="none">
          <path d="M210 112 Q 290 88, 370 112" stroke={pal.accent} strokeWidth="3.5" />
          <rect x="235" y="42" width="110" height="52" rx="8" fill="#FFFFFF" fillOpacity="0.1" />
          <polygon points="282,56 304,68 282,80" fill="#FFFFFF" fillOpacity="0.45" stroke="none" />
        </g>
      )}

      {category === 'Concerts' && (
        <g stroke="#FFFFFF" strokeOpacity="0.32" strokeWidth="2.5" fill="none">
          <path d="M40 120 Q 110 55, 190 105 T 360 70" />
          <circle cx="290" cy="92" r="20" fill={pal.accent} fillOpacity="0.35" stroke="none" />
          <rect x="200" y="75" width="8" height="44" rx="4" fill="#FFFFFF" fillOpacity="0.35" stroke="none" />
          <rect x="216" y="60" width="8" height="59" rx="4" fill="#FFFFFF" fillOpacity="0.45" stroke="none" />
          <rect x="232" y="85" width="8" height="34" rx="4" fill="#FFFFFF" fillOpacity="0.35" stroke="none" />
        </g>
      )}

      {category === 'Workshops' && (
        <g fill="none" stroke="#FFFFFF" strokeOpacity="0.3">
          <rect x="240" y="42" width="110" height="74" rx="10" strokeWidth="2.5" />
          <line x1="258" y1="64" x2="326" y2="64" strokeWidth="3" stroke={pal.accent} />
          <line x1="258" y1="80" x2="310" y2="80" strokeWidth="2.5" />
          <line x1="258" y1="95" x2="294" y2="95" strokeWidth="2.5" />
        </g>
      )}

      {category === 'College Events' && (
        <g fill="#FFFFFF" fillOpacity="0.22">
          <polygon points="295,45 350,70 295,95 240,70" />
          <rect x="262" y="92" width="66" height="24" rx="6" fill={pal.accent} fillOpacity="0.35" />
        </g>
      )}

      {category === 'Festivals' && (
        <g>
          <circle cx="295" cy="78" r="34" fill={pal.accent} fillOpacity="0.32" />
          <circle cx="250" cy="96" r="18" fill="#FFFFFF" fillOpacity="0.2" />
          <circle cx="338" cy="100" r="14" fill="#16C79A" fillOpacity="0.4" />
        </g>
      )}

      {category === 'Sports' && (
        <g stroke="#FFFFFF" strokeOpacity="0.28" strokeWidth="2.5" fill="none">
          <circle cx="295" cy="82" r="32" />
          <path d="M263 82 H327 M295 50 V114" />
          <path d="M40 124 H180" stroke={pal.accent} strokeWidth="4" strokeLinecap="round" />
        </g>
      )}

      {category === 'Bus / Travel' && (
        <g fill="none" stroke="#FFFFFF" strokeOpacity="0.34" strokeWidth="2.5" strokeLinecap="round">
          <path d="M40 112 C 120 48, 230 128, 355 56" strokeDasharray="6 6" />
          <circle cx="355" cy="56" r="10" fill={pal.accent} fillOpacity="0.6" stroke="none" />
          <circle cx="195" cy="88" r="6" fill="#FFFFFF" fillOpacity="0.55" stroke="none" />
        </g>
      )}
    </svg>
  );
}

export function SearchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#646982" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

export function CalendarIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect width="18" height="18" x="3" y="4" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  );
}

export function MapPinIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}

export function TicketIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
      <path d="M13 5v2M13 17v2M13 11v2" />
    </svg>
  );
}

export function ClockIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  );
}

export function ShieldCheckIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

export function UsersIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

export function GoogleIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53Z"
      />
    </svg>
  );
}

export function EyeIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function EyeOffIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
      <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
      <line x1="2" x2="22" y1="2" y2="22" />
    </svg>
  );
}

export function QrCodeIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect width="5" height="5" x="3" y="3" rx="1" />
      <rect width="5" height="5" x="16" y="3" rx="1" />
      <rect width="5" height="5" x="3" y="16" rx="1" />
      <path d="M21 16h-3a2 2 0 0 0-2 2v3" />
      <path d="M21 21v.01" />
      <path d="M12 7v3a2 2 0 0 1-2 2H7" />
      <path d="M3 12h.01" />
      <path d="M12 3h.01" />
      <path d="M12 16v.01" />
      <path d="M16 12h1" />
      <path d="M21 12v.01" />
      <path d="M12 21v-1" />
    </svg>
  );
}

export function ArrowLeftIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m12 19-7-7 7-7" />
      <path d="M19 12H5" />
    </svg>
  );
}
