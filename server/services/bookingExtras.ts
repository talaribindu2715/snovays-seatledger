import { SeatLayoutMode, resolveSeatLayoutMode } from './seatMap';

export interface AddonDefinition {
  id: string;
  name: string;
  description: string;
  price_inr: number;
  modes: SeatLayoutMode[];
}

export interface SelectedAddonItem {
  id: string;
  name: string;
  price_inr: number;
}

export const DEFAULT_BUS_BOARDING_POINTS = [
  'Gachibowli Hub — 10:00 PM',
  'KPHB Metro — 10:30 PM',
  'LB Nagar — 11:00 PM',
];

export const DEFAULT_BUS_DROPPING_POINTS = [
  'Electronic City — 06:00 AM',
  'Majestic Terminal — 06:30 AM',
];

export const ADDON_CATALOG: AddonDefinition[] = [
  {
    id: 'popcorn-combo',
    name: 'Popcorn & Beverage Combo',
    description: 'Large caramel/salted popcorn + chilled drink ready at seat',
    price_inr: 199,
    modes: ['cinema', 'sports', 'concert'],
  },
  {
    id: 'vip-fast-track',
    name: 'VIP Fast-Track Entry',
    description: 'Skip standard security lines via priority express lane',
    price_inr: 149,
    modes: ['cinema', 'concert', 'sports', 'workshop'],
  },
  {
    id: 'travel-snack-kit',
    name: 'Travel Comfort & Snack Kit',
    description: 'Neck pillow, bottled water, wipes & gourmet snack box',
    price_inr: 99,
    modes: ['bus'],
  },
  {
    id: 'priority-boarding-bus',
    name: 'Priority Boarding & Luggage Tag',
    description: 'Early coach boarding & tagged express luggage bay handling',
    price_inr: 149,
    modes: ['bus'],
  },
  {
    id: 'concert-merch-pack',
    name: 'Official Festival Glow & Merch Pack',
    description: 'LED wristband + commemorative tour tote',
    price_inr: 299,
    modes: ['concert'],
  },
  {
    id: 'workshop-swag-kit',
    name: 'Printed Handbook & Artisan Coffee Box',
    description: 'Spiral-bound workbook + coffee & pastry pass',
    price_inr: 149,
    modes: ['workshop'],
  },
  {
    id: 'stadium-fan-kit',
    name: 'Stadium Cheering Pack & Jersey Scarf',
    description: 'Team scarf + priority pavilion refreshment coupon',
    price_inr: 249,
    modes: ['sports'],
  },
];

const ADDON_BY_ID = new Map(ADDON_CATALOG.map((a) => [a.id, a]));

export function normalizePointList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function resolveEventTravelPoints(
  meta: { category?: string | null; name?: string | null; venue?: string | null; description?: string | null },
  boardingPointsRaw?: unknown,
  droppingPointsRaw?: unknown
): { boarding_points: string[]; dropping_points: string[] } {
  const mode = resolveSeatLayoutMode({
    category: meta.category ?? undefined,
    name: meta.name ?? undefined,
    venue: meta.venue ?? undefined,
    description: meta.description ?? undefined,
  });
  const boarding = normalizePointList(boardingPointsRaw);
  const dropping = normalizePointList(droppingPointsRaw);

  if (mode !== 'bus') {
    return { boarding_points: boarding, dropping_points: dropping };
  }

  return {
    boarding_points: boarding.length > 0 ? boarding : [...DEFAULT_BUS_BOARDING_POINTS],
    dropping_points: dropping.length > 0 ? dropping : [...DEFAULT_BUS_DROPPING_POINTS],
  };
}

export function normalizeSelectedAddons(rawIds: unknown): {
  addons: SelectedAddonItem[];
  addonsInr: number;
} {
  if (!Array.isArray(rawIds)) {
    return { addons: [], addonsInr: 0 };
  }
  const seen = new Set<string>();
  const addons: SelectedAddonItem[] = [];
  let addonsInr = 0;

  for (const rawId of rawIds) {
    if (typeof rawId !== 'string') continue;
    const id = rawId.trim();
    if (!id || seen.has(id)) continue;
    const def = ADDON_BY_ID.get(id);
    if (!def) continue;
    seen.add(id);
    addons.push({
      id: def.id,
      name: def.name,
      price_inr: def.price_inr,
    });
    addonsInr += def.price_inr;
  }

  return { addons, addonsInr };
}

export function normalizeStoredAddons(raw: unknown): SelectedAddonItem[] {
  if (!Array.isArray(raw)) return [];
  const out: SelectedAddonItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id === 'string' && typeof rec.name === 'string') {
      out.push({
        id: rec.id,
        name: rec.name,
        price_inr: Math.max(0, Number(rec.price_inr) || 0),
      });
    }
  }
  return out;
}
