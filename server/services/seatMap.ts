export type SeatLayoutMode = 'cinema' | 'bus' | 'concert' | 'workshop' | 'sports';

export interface SeatSlot {
  label: string;
  display_label: string;
  row: string;
  number: number;
  section: string;
  tier: string;
  multiplier: number;
  price_inr: number;
  deck?: 'Lower Deck' | 'Upper Deck';
  position_tag?: 'Window' | 'Aisle' | 'Middle';
}

export interface EventLayoutMeta {
  category?: string;
  name?: string;
  description?: string;
  venue?: string;
}

export function resolveSeatLayoutMode(meta: EventLayoutMeta): SeatLayoutMode {
  const cat = (meta.category ?? '').trim().toLowerCase();
  if (cat === 'movies' || cat === 'movie' || cat === 'theatre' || cat === 'theater') {
    return 'cinema';
  }
  if (cat === 'bus / travel' || cat === 'bus' || cat === 'travel') {
    return 'bus';
  }
  if (cat === 'concerts' || cat === 'concert' || cat === 'festivals' || cat === 'festival') {
    return 'concert';
  }
  if (
    cat === 'workshops' ||
    cat === 'workshop' ||
    cat === 'college events' ||
    cat === 'college fest'
  ) {
    return 'workshop';
  }
  if (cat === 'sports' || cat === 'sport') {
    return 'sports';
  }

  const text = `${meta.name ?? ''} ${meta.description ?? ''} ${meta.venue ?? ''}`.toLowerCase();
  if (/(movie|cinema|theatre|theater|imax|film|screen|multiplex|showtime)/.test(text)) {
    return 'cinema';
  }
  if (/(bus|travel|coach|sleeper|volvo|express|shuttle|tour|trip|yatra)/.test(text)) {
    return 'bus';
  }
  if (/(sport|match|derby|stadium|pitch|court|cricket|football|marathon|cup)/.test(text)) {
    return 'sports';
  }
  if (
    /(workshop|bootcamp|seminar|lab|conference|training|coding|system|tech|college|campus|hackathon)/.test(
      text
    )
  ) {
    return 'workshop';
  }
  return 'concert';
}

export function getLayoutDisplayTitle(mode: SeatLayoutMode): string {
  switch (mode) {
    case 'cinema':
      return 'Cinema Hall';
    case 'bus':
      return '2+2 Bus Coach';
    case 'concert':
      return 'Concert Arena';
    case 'workshop':
      return 'Workshop Pods';
    case 'sports':
      return 'Stadium Pavilion';
  }
}

function rowIndexToAlpha(rowIdx: number): string {
  let n = rowIdx;
  let label = '';
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}

function priceWithMultiplier(basePriceInr: number, multiplier: number): number {
  const safeBase = Math.max(0, Number(basePriceInr) || 0);
  return Math.round(safeBase * multiplier);
}

function generateCinemaSlots(capacity: number, basePriceInr: number): SeatSlot[] {
  const slots: SeatSlot[] = [];
  for (let i = 0; i < capacity; i++) {
    const rowIdx = Math.floor(i / 10);
    const row = rowIndexToAlpha(rowIdx);
    const number = (i % 10) + 1;
    const label = `${row}${number}`;
    let tier = 'Classic';
    let multiplier = 1.0;
    if (rowIdx >= 5) {
      tier = 'Recliner VIP';
      multiplier = 1.5;
    } else if (rowIdx >= 2) {
      tier = 'Prime';
      multiplier = 1.2;
    }
    const display_label =
      tier === 'Recliner VIP' ? `Recliner ${label}` : `${tier} ${label}`;
    slots.push({
      label,
      display_label,
      row,
      number,
      section: tier,
      tier,
      multiplier,
      price_inr: priceWithMultiplier(basePriceInr, multiplier),
    });
  }
  return slots;
}

function generateBusDeckSlots(
  deckCount: number,
  deck: 'Lower Deck' | 'Upper Deck',
  basePriceInr: number
): SeatSlot[] {
  const slots: SeatSlot[] = [];
  const prefix = deck === 'Upper Deck' ? 'U' : '';
  const hasBackBench = deckCount >= 9 && deckCount % 4 === 1;
  const standardCount = hasBackBench ? deckCount - 5 : deckCount;
  const standardRows = Math.ceil(standardCount / 4);
  const cols = ['A', 'B', 'C', 'D'] as const;

  let produced = 0;
  for (let r = 1; r <= standardRows && produced < standardCount; r++) {
    for (let c = 0; c < 4 && produced < standardCount; c++) {
      const colChar = cols[c];
      const label = `${prefix}${r}${colChar}`;
      const pos: 'Window' | 'Aisle' = c === 0 || c === 3 ? 'Window' : 'Aisle';
      slots.push({
        label,
        display_label: `${label} (${pos})`,
        row: `${prefix}${r}`,
        number: c + 1,
        section: deck,
        tier: pos,
        multiplier: 1.0,
        price_inr: priceWithMultiplier(basePriceInr, 1.0),
        deck,
        position_tag: pos,
      });
      produced++;
    }
  }

  if (hasBackBench) {
    const benchRow = standardRows + 1;
    const benchCols = ['A', 'B', 'C', 'D', 'E'] as const;
    for (let c = 0; c < 5; c++) {
      const label = `${prefix}${benchRow}${benchCols[c]}`;
      const pos: 'Window' | 'Middle' = c === 0 || c === 4 ? 'Window' : 'Middle';
      slots.push({
        label,
        display_label: `${label} (${pos})`,
        row: `${prefix}${benchRow}-BENCH`,
        number: c + 1,
        section: `${deck} • Back Bench`,
        tier: 'Back Bench',
        multiplier: 1.0,
        price_inr: priceWithMultiplier(basePriceInr, 1.0),
        deck,
        position_tag: pos,
      });
    }
  }

  return slots;
}

function generateBusSlots(capacity: number, basePriceInr: number): SeatSlot[] {
  if (capacity > 24) {
    const lowerCount = Math.ceil(capacity / 2);
    const upperCount = capacity - lowerCount;
    return [
      ...generateBusDeckSlots(lowerCount, 'Lower Deck', basePriceInr),
      ...generateBusDeckSlots(upperCount, 'Upper Deck', basePriceInr),
    ];
  }
  return generateBusDeckSlots(capacity, 'Lower Deck', basePriceInr);
}

function generateConcertSlots(capacity: number, basePriceInr: number): SeatSlot[] {
  const vipCount = capacity >= 10 ? Math.max(4, Math.round(capacity * 0.2)) : 0;
  const goldCount = capacity >= 8 ? Math.max(4, Math.round(capacity * 0.35)) : 0;
  const generalCount = Math.max(0, capacity - vipCount - goldCount);

  const slots: SeatSlot[] = [];
  for (let i = 1; i <= vipCount; i++) {
    const label = `VIP-${i}`;
    slots.push({
      label,
      display_label: `${label} (VIP Pit)`,
      row: `VIP-${Math.ceil(i / 8)}`,
      number: ((i - 1) % 8) + 1,
      section: 'VIP Pit / Front Stage',
      tier: 'VIP Pit',
      multiplier: 1.5,
      price_inr: priceWithMultiplier(basePriceInr, 1.5),
    });
  }
  for (let i = 1; i <= goldCount; i++) {
    const label = `G-${i}`;
    slots.push({
      label,
      display_label: `${label} (Gold Zone)`,
      row: `GOLD-${Math.ceil(i / 10)}`,
      number: ((i - 1) % 10) + 1,
      section: 'Gold Fan Zone',
      tier: 'Gold Zone',
      multiplier: 1.2,
      price_inr: priceWithMultiplier(basePriceInr, 1.2),
    });
  }
  for (let i = 1; i <= generalCount; i++) {
    const label = `GA-${i}`;
    slots.push({
      label,
      display_label: `${label} (General)`,
      row: `GA-${Math.ceil(i / 10)}`,
      number: ((i - 1) % 10) + 1,
      section: 'General Arena',
      tier: 'General Arena',
      multiplier: 1.0,
      price_inr: priceWithMultiplier(basePriceInr, 1.0),
    });
  }
  return slots;
}

function generateWorkshopSlots(capacity: number, basePriceInr: number): SeatSlot[] {
  const seatsPerTable = 4;
  const slots: SeatSlot[] = [];
  for (let i = 0; i < capacity; i++) {
    const tableNum = Math.floor(i / seatsPerTable) + 1;
    const seatNum = (i % seatsPerTable) + 1;
    const label = `T${tableNum}-S${seatNum}`;
    slots.push({
      label,
      display_label: label,
      row: `Table ${tableNum}`,
      number: seatNum,
      section: `Table Pod T${tableNum}`,
      tier: 'Workshop Pod',
      multiplier: 1.0,
      price_inr: priceWithMultiplier(basePriceInr, 1.0),
    });
  }
  return slots;
}

function generateSportsSlots(capacity: number, basePriceInr: number): SeatSlot[] {
  const vipCount = capacity >= 10 ? Math.max(4, Math.round(capacity * 0.16)) : 0;
  const northCount = capacity >= 8 ? Math.max(4, Math.round(capacity * 0.42)) : 0;
  const eastCount = Math.max(0, capacity - vipCount - northCount);

  const slots: SeatSlot[] = [];
  for (let i = 1; i <= vipCount; i++) {
    const label = `VIP-${String(i).padStart(2, '0')}`;
    slots.push({
      label,
      display_label: `${label} (VIP Box)`,
      row: `VIP-${Math.ceil(i / 8)}`,
      number: ((i - 1) % 8) + 1,
      section: 'VIP Box',
      tier: 'VIP Box',
      multiplier: 1.5,
      price_inr: priceWithMultiplier(basePriceInr, 1.5),
    });
  }
  for (let i = 1; i <= northCount; i++) {
    const label = `N-${100 + i}`;
    slots.push({
      label,
      display_label: `${label} (North Pavilion)`,
      row: `N-${Math.ceil(i / 10)}`,
      number: ((i - 1) % 10) + 1,
      section: 'North Pavilion',
      tier: 'North Pavilion',
      multiplier: 1.2,
      price_inr: priceWithMultiplier(basePriceInr, 1.2),
    });
  }
  for (let i = 1; i <= eastCount; i++) {
    const label = `E-${200 + i}`;
    slots.push({
      label,
      display_label: `${label} (East Stand)`,
      row: `E-${Math.ceil(i / 10)}`,
      number: ((i - 1) % 10) + 1,
      section: 'East Stand',
      tier: 'East Stand',
      multiplier: 1.0,
      price_inr: priceWithMultiplier(basePriceInr, 1.0),
    });
  }
  return slots;
}

/**
 * Generates domain-accurate seat slots for an event based on its category & metadata.
 */
export function generateSeatSlots(
  capacity: number,
  meta: EventLayoutMeta = {},
  basePriceInr = 0
): SeatSlot[] {
  const mode = resolveSeatLayoutMode(meta);
  switch (mode) {
    case 'cinema':
      return generateCinemaSlots(capacity, basePriceInr);
    case 'bus':
      return generateBusSlots(capacity, basePriceInr);
    case 'concert':
      return generateConcertSlots(capacity, basePriceInr);
    case 'workshop':
      return generateWorkshopSlots(capacity, basePriceInr);
    case 'sports':
      return generateSportsSlots(capacity, basePriceInr);
  }
}

export function normalizeSeatLabels(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = item.trim().toUpperCase();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    labels.push(cleaned);
  }
  return labels;
}

/**
 * Resolves seat labels to descriptive UI labels (e.g., "1A (Window)", "Recliner F4")
 * and computes exact server-verified subtotal including seat tier multipliers.
 */
export function resolveSeatPricingAndLabels(
  capacity: number,
  basePriceInr: number,
  meta: EventLayoutMeta,
  seatsCount: number,
  rawSeatLabels: unknown
): {
  layoutMode: SeatLayoutMode;
  seatLabels: string[];
  seatDisplayLabels: string[];
  subtotalInr: number;
} {
  const layoutMode = resolveSeatLayoutMode(meta);
  const seatLabels = normalizeSeatLabels(rawSeatLabels);
  if (seatLabels.length === 0) {
    return {
      layoutMode,
      seatLabels: [],
      seatDisplayLabels: [],
      subtotalInr: Math.max(0, basePriceInr) * seatsCount,
    };
  }

  const slotMap = new Map(
    generateSeatSlots(capacity, meta, basePriceInr).map((s) => [s.label, s])
  );

  let subtotalInr = 0;
  const seatDisplayLabels: string[] = [];
  for (const lbl of seatLabels) {
    const slot = slotMap.get(lbl);
    if (slot) {
      subtotalInr += slot.price_inr;
      seatDisplayLabels.push(slot.display_label);
    } else {
      subtotalInr += Math.max(0, basePriceInr);
      seatDisplayLabels.push(lbl);
    }
  }

  return {
    layoutMode,
    seatLabels,
    seatDisplayLabels,
    subtotalInr,
  };
}
