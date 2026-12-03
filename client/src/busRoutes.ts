export interface BusStopPoint {
  id: string;
  name: string;
  shortName: string;
  timeLabel: string;
  distanceKm: number;
  stopType: 'ORIGIN' | 'STOP' | 'DESTINATION';
  t: number; // 0..1 normalized position along highway path
}

export interface BusRouteInfo {
  corridorLabel: string;
  originName: string;
  destinationName: string;
  totalDistanceKm: number;
  stops: BusStopPoint[];
  boardingStopIdx: number;
  droppingStopIdx: number;
  defaultProgressPct: number;
}

function formatClockFromBase(baseDate: Date, offsetMinutes: number): string {
  const d = new Date(baseDate.getTime() + offsetMinutes * 60 * 1000);
  if (Number.isNaN(d.getTime())) return 'TBA';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function parseFromToCities(name: string, city: string, venue: string): { from: string; to: string } {
  const match = /^(.+?)\s+(?:to|->|—|-)\s+([^-—(]+?)(?:\s+(?:volvo|sleeper|express|bus|coach|ac|semi|night).*)?$/i.exec(
    name.trim()
  );
  if (match) {
    return {
      from: match[1].trim(),
      to: match[2].trim(),
    };
  }
  return {
    from: city.trim() || 'Origin Hub',
    to: venue.trim() || 'Destination Terminal',
  };
}

function findMatchingStopIdx(
  stops: BusStopPoint[],
  targetLabel: string | null | undefined,
  fallbackIdx: number
): number {
  if (!targetLabel) return fallbackIdx;
  const cleanTarget = targetLabel.split('—')[0].trim().toLowerCase();
  if (!cleanTarget) return fallbackIdx;
  const idx = stops.findIndex(
    (s) =>
      s.name.toLowerCase().includes(cleanTarget) ||
      cleanTarget.includes(s.shortName.toLowerCase())
  );
  return idx >= 0 ? idx : fallbackIdx;
}

export function buildBusRouteInfo(input: {
  name: string;
  city?: string;
  venue?: string;
  event_date: string;
  boarding_point?: string | null;
  dropping_point?: string | null;
  live_stage?: string | null;
}): BusRouteInfo {
  const hay = `${input.name} ${input.city || ''} ${input.venue || ''}`.toLowerCase();
  const isBlrGoa = hay.includes('bengaluru') && hay.includes('goa');

  let stops: BusStopPoint[];
  let corridorLabel: string;
  let originName: string;
  let destinationName: string;

  if (isBlrGoa) {
    corridorLabel = 'NH-48 • Express Sleeper Corridor';
    originName = 'Bengaluru';
    destinationName = 'Goa';
    stops = [
      {
        id: 'stop-0',
        name: 'Majestic Terminal, Bengaluru',
        shortName: 'Bengaluru',
        timeLabel: '10:00 PM',
        distanceKm: 0,
        stopType: 'ORIGIN',
        t: 0,
      },
      {
        id: 'stop-1',
        name: 'Tumakuru Bypass',
        shortName: 'Tumakuru',
        timeLabel: '11:15 PM',
        distanceKm: 72,
        stopType: 'STOP',
        t: 0.16,
      },
      {
        id: 'stop-2',
        name: 'Chitradurga Highway Plaza',
        shortName: 'Chitradurga',
        timeLabel: '01:30 AM',
        distanceKm: 205,
        stopType: 'STOP',
        t: 0.38,
      },
      {
        id: 'stop-3',
        name: 'Hubballi Junction',
        shortName: 'Hubballi',
        timeLabel: '04:15 AM',
        distanceKm: 412,
        stopType: 'STOP',
        t: 0.65,
      },
      {
        id: 'stop-4',
        name: 'Belagavi Halt',
        shortName: 'Belagavi',
        timeLabel: '05:45 AM',
        distanceKm: 508,
        stopType: 'STOP',
        t: 0.84,
      },
      {
        id: 'stop-5',
        name: 'Panaji / Madgaon Terminal, Goa',
        shortName: 'Goa',
        timeLabel: '07:30 AM',
        distanceKm: 592,
        stopType: 'DESTINATION',
        t: 1,
      },
    ];
  } else {
    const { from, to } = parseFromToCities(input.name, input.city || '', input.venue || '');
    originName = from;
    destinationName = to;
    corridorLabel = `${from} → ${to} • Intercity Highway`;
    const base = new Date(input.event_date);
    const bName = input.boarding_point?.split('—')[0]?.trim() || `${from} Central Hub`;
    const dName = input.dropping_point?.split('—')[0]?.trim() || `${to} Terminal`;

    stops = [
      {
        id: 'stop-0',
        name: bName,
        shortName: from,
        timeLabel: formatClockFromBase(base, 0),
        distanceKm: 0,
        stopType: 'ORIGIN',
        t: 0,
      },
      {
        id: 'stop-1',
        name: `${from} Outer Ring Pickup`,
        shortName: 'Outer Ring',
        timeLabel: formatClockFromBase(base, 45),
        distanceKm: 38,
        stopType: 'STOP',
        t: 0.2,
      },
      {
        id: 'stop-2',
        name: 'Midway Food & Fuel Plaza',
        shortName: 'Midway Halt',
        timeLabel: formatClockFromBase(base, 165),
        distanceKm: 175,
        stopType: 'STOP',
        t: 0.48,
      },
      {
        id: 'stop-3',
        name: `${to} Highway Bypass`,
        shortName: 'Bypass',
        timeLabel: formatClockFromBase(base, 285),
        distanceKm: 310,
        stopType: 'STOP',
        t: 0.76,
      },
      {
        id: 'stop-4',
        name: dName,
        shortName: to,
        timeLabel: formatClockFromBase(base, 360),
        distanceKm: 370,
        stopType: 'DESTINATION',
        t: 1,
      },
    ];
  }

  const totalDistanceKm = stops[stops.length - 1].distanceKm;
  const boardingStopIdx = findMatchingStopIdx(stops, input.boarding_point, 0);
  let droppingStopIdx = findMatchingStopIdx(stops, input.dropping_point, stops.length - 1);
  if (droppingStopIdx <= boardingStopIdx) {
    droppingStopIdx = stops.length - 1;
  }

  let defaultProgressPct = 56;
  const stage = (input.live_stage || '').toUpperCase();
  if (stage === 'STAGE_0') defaultProgressPct = 0;
  else if (stage === 'STAGE_1') defaultProgressPct = 16;
  else if (stage === 'STAGE_2') defaultProgressPct = 62;
  else if (stage === 'STAGE_3') defaultProgressPct = 100;

  return {
    corridorLabel,
    originName,
    destinationName,
    totalDistanceKm,
    stops,
    boardingStopIdx,
    droppingStopIdx,
    defaultProgressPct,
  };
}
