import { resolveEventCategory, type EventCategory } from './components/Icons';

export interface CoverPreset {
  id: string;
  label: string;
  category: EventCategory;
  url: string;
}

export const COVER_IMAGE_PRESETS: CoverPreset[] = [
  {
    id: 'movies',
    label: 'Movies & IMAX',
    category: 'Movies',
    url: 'https://images.unsplash.com/photo-1517604931442-7e0c8ed2963c?auto=format&fit=crop&w=1200&q=80',
  },
  {
    id: 'bus',
    label: 'Bus / Travel',
    category: 'Bus / Travel',
    url: 'https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?auto=format&fit=crop&w=1200&q=80',
  },
  {
    id: 'concerts',
    label: 'Concerts & Live',
    category: 'Concerts',
    url: 'https://images.unsplash.com/photo-1470229722913-7c0e2dbbafd3?auto=format&fit=crop&w=1200&q=80',
  },
  {
    id: 'festivals',
    label: 'Festivals',
    category: 'Festivals',
    url: 'https://images.unsplash.com/photo-1533174072545-7a4b6ad7a6c3?auto=format&fit=crop&w=1200&q=80',
  },
  {
    id: 'workshops',
    label: 'Workshops & Tech',
    category: 'Workshops',
    url: 'https://images.unsplash.com/photo-1540575467063-178a50c2df87?auto=format&fit=crop&w=1200&q=80',
  },
  {
    id: 'sports',
    label: 'Sports Stadium',
    category: 'Sports',
    url: 'https://images.unsplash.com/photo-1540747913346-19e32dc3e97e?auto=format&fit=crop&w=1200&q=80',
  },
];

const CATEGORY_GALLERY: Record<EventCategory, string[]> = {
  Movies: [
    'https://images.unsplash.com/photo-1517604931442-7e0c8ed2963c?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1536440136628-849c177e76a1?auto=format&fit=crop&w=1200&q=80',
  ],
  'Bus / Travel': [
    'https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1570125909232-eb263c188f7e?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1469854523086-cc02fe5d8800?auto=format&fit=crop&w=1200&q=80',
  ],
  Concerts: [
    'https://images.unsplash.com/photo-1470229722913-7c0e2dbbafd3?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1501386761578-eac5c94b800a?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1459749411175-04bf5292ceea?auto=format&fit=crop&w=1200&q=80',
  ],
  Festivals: [
    'https://images.unsplash.com/photo-1533174072545-7a4b6ad7a6c3?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=1200&q=80',
  ],
  Workshops: [
    'https://images.unsplash.com/photo-1540575467063-178a50c2df87?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1504384308090-c894fdcc538d?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1515187029135-18ee286d815b?auto=format&fit=crop&w=1200&q=80',
  ],
  'College Events': [
    'https://images.unsplash.com/photo-1523580494863-6f3031224c94?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1505373877841-8d25f7d46678?auto=format&fit=crop&w=1200&q=80',
  ],
  Sports: [
    'https://images.unsplash.com/photo-1540747913346-19e32dc3e97e?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1574629810360-7efbbe195018?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1461896836934-ffe607ba8211?auto=format&fit=crop&w=1200&q=80',
  ],
};

function hashSeed(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function getEventCoverImage(event: {
  id?: string;
  name: string;
  category?: string;
  description?: string;
  venue?: string;
  image_url?: string | null;
}): string {
  const custom = event.image_url?.trim();
  if (custom) {
    return custom;
  }

  const text = `${event.name} ${event.description || ''} ${event.venue || ''}`.toLowerCase();

  // Specific keyword matches before category gallery lookup
  if (/interstellar|sci-fi|space|cosmic|imax/.test(text)) {
    return 'https://images.unsplash.com/photo-1489599849927-2ee91cede3ba?auto=format&fit=crop&w=1200&q=80';
  }
  if (/lantern|diwali|holi|firework/.test(text)) {
    return 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=1200&q=80';
  }
  if (/synthwave|edm|dj|electronic|neon/.test(text)) {
    return 'https://images.unsplash.com/photo-1470229722913-7c0e2dbbafd3?auto=format&fit=crop&w=1200&q=80';
  }
  if (/acoustic|indie|unplugged|jazz/.test(text)) {
    return 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=1200&q=80';
  }
  if (/volvo|sleeper|coach|express|bus/.test(text)) {
    return 'https://images.unsplash.com/photo-1544620347-c4fd4a3d5957?auto=format&fit=crop&w=1200&q=80';
  }
  if (/hackathon|ai|ml|coding|cloud|postgresql|system/.test(text)) {
    return 'https://images.unsplash.com/photo-1504384308090-c894fdcc538d?auto=format&fit=crop&w=1200&q=80';
  }
  if (/cricket|derby|stadium|football|match/.test(text)) {
    return 'https://images.unsplash.com/photo-1540747913346-19e32dc3e97e?auto=format&fit=crop&w=1200&q=80';
  }

  const category = resolveEventCategory(
    event.category,
    event.name,
    event.description || '',
    event.venue || '',
  );
  const options = CATEGORY_GALLERY[category] || CATEGORY_GALLERY.Concerts;
  const idx = hashSeed(event.id || event.name) % options.length;
  return options[idx];
}
