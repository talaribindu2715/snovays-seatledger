import { SeatLayoutMode } from './types';

export interface AddonItemDefinition {
  id: string;
  name: string;
  description: string;
  price_inr: number;
  modes: SeatLayoutMode[];
}

export const CLIENT_ADDON_CATALOG: AddonItemDefinition[] = [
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

export function resolveClientLayoutMode(category?: string, name?: string, venue?: string): SeatLayoutMode {
  const cat = (category || '').toLowerCase();
  const hay = `${name || ''} ${venue || ''}`.toLowerCase();
  if (cat.includes('movie') || cat.includes('cinema') || cat.includes('theatre')) return 'cinema';
  if (cat.includes('bus') || cat.includes('travel') || cat.includes('coach')) return 'bus';
  if (cat.includes('workshop') || cat.includes('college') || cat.includes('tech')) return 'workshop';
  if (cat.includes('sport') || cat.includes('cricket') || cat.includes('match')) return 'sports';
  if (cat.includes('concert') || cat.includes('festival') || cat.includes('music')) return 'concert';
  if (hay.includes('imax') || hay.includes('cinema') || hay.includes('screen')) return 'cinema';
  if (hay.includes('volvo') || hay.includes('bus') || hay.includes('sleeper')) return 'bus';
  if (hay.includes('workshop') || hay.includes('hackathon') || hay.includes('bootcamp')) return 'workshop';
  if (hay.includes('stadium') || hay.includes('derby') || hay.includes('match')) return 'sports';
  return 'concert';
}

export function getAddonsForEvent(category?: string, name?: string, venue?: string): AddonItemDefinition[] {
  const mode = resolveClientLayoutMode(category, name, venue);
  return CLIENT_ADDON_CATALOG.filter((a) => a.modes.includes(mode));
}
