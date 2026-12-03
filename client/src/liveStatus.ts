import { resolveClientLayoutMode } from './addons';
import { EventItem, SeatLayoutMode } from './types';

export interface LiveStageConfig {
  mode: SeatLayoutMode;
  stages: [string, string, string, string];
  contextBadge: string;
  routeSummary?: string;
}

export interface ResolvedLiveStatus extends LiveStageConfig {
  activeIndex: number;
  currentLabel: string;
  isManualOverride: boolean;
}

function deriveContextBadge(mode: SeatLayoutMode, ev: Pick<EventItem, 'name' | 'category' | 'venue' | 'boarding_points' | 'dropping_points'>): {
  contextBadge: string;
  routeSummary?: string;
} {
  const venue = (ev.venue || '').trim();
  const catLower = (ev.category || '').trim().toLowerCase();

  switch (mode) {
    case 'cinema': {
      const hasScreen = /screen|imax|audi/i.test(venue);
      return {
        contextBadge: hasScreen ? venue : venue ? `${venue} • Screen 1` : 'Auditorium Screen 1',
      };
    }
    case 'concert':
      return {
        contextBadge: catLower.includes('festival')
          ? 'Main Stage • Festival Gate A'
          : 'Main Stage • Entry Gate A',
      };
    case 'workshop':
      return {
        contextBadge: catLower.includes('college')
          ? 'Campus Track • Auditorium & Lab'
          : 'Interactive Lab • Hall Track',
      };
    case 'sports':
      return {
        contextBadge: 'North Pavilion & VIP Box • Stand A',
      };
    case 'bus': {
      const startStop = ev.boarding_points?.[0]?.split('—')[0]?.trim() || 'Origin Hub';
      const endStop = ev.dropping_points?.[0]?.split('—')[0]?.trim() || 'Destination';
      return {
        contextBadge: '2+2 Sleeper Coach',
        routeSummary: `${startStop} → ${endStop}`,
      };
    }
  }
}

export function getLiveStageConfig(
  ev: Pick<EventItem, 'name' | 'category' | 'venue' | 'boarding_points' | 'dropping_points'>
): LiveStageConfig {
  const mode = resolveClientLayoutMode(ev.category, ev.name, ev.venue);
  const { contextBadge, routeSummary } = deriveContextBadge(mode, ev);

  const stageMap: Record<SeatLayoutMode, [string, string, string, string]> = {
    cinema: ['Scheduled', 'Gates Opening', 'Now Screening', 'Completed'],
    concert: ['Gates Open', 'Warmup Set', 'Main Stage Live', 'Completed'],
    workshop: ['Seats Open', 'Check-In Ready', 'Session Live', 'Completed'],
    sports: ['Gates Open', 'Pre-Match', 'Match Live', 'Full Time'],
    bus: ['Scheduled', 'Boarding Open', 'En Route', 'Arrived'],
  };

  return {
    mode,
    stages: stageMap[mode],
    contextBadge,
    routeSummary,
  };
}

export function parseManualStageIndex(liveStage: string | null | undefined): number | null {
  if (!liveStage) return null;
  const match = /^STAGE_([0-3])$/.exec(liveStage.trim().toUpperCase());
  return match ? Number(match[1]) : null;
}

export function resolveEventLiveStatus(
  ev: Pick<
    EventItem,
    | 'name'
    | 'category'
    | 'venue'
    | 'event_date'
    | 'capacity'
    | 'confirmed_bookings'
    | 'active_holds'
    | 'boarding_points'
    | 'dropping_points'
    | 'live_stage'
  >,
  overridePreviewIndex?: number | null
): ResolvedLiveStatus {
  const config = getLiveStageConfig(ev);
  const manualIdx = parseManualStageIndex(ev.live_stage);

  let activeIndex: number;
  let isManualOverride = false;

  if (overridePreviewIndex !== undefined && overridePreviewIndex !== null) {
    activeIndex = Math.max(0, Math.min(3, overridePreviewIndex));
    isManualOverride = true;
  } else if (manualIdx !== null) {
    activeIndex = manualIdx;
    isManualOverride = true;
  } else {
    const nowMs = Date.now();
    const startMs = new Date(ev.event_date).getTime();
    const occupancy =
      ev.capacity > 0 ? (ev.confirmed_bookings + ev.active_holds) / ev.capacity : 0;

    if (nowMs >= startMs + 3 * 60 * 60 * 1000) {
      activeIndex = 3;
    } else if (nowMs >= startMs - 15 * 60 * 1000) {
      activeIndex = 2;
    } else if (nowMs >= startMs - 48 * 60 * 60 * 1000 || occupancy >= 0.5) {
      activeIndex = 1;
    } else {
      activeIndex = 0;
    }
  }

  return {
    ...config,
    activeIndex,
    currentLabel: config.stages[activeIndex],
    isManualOverride,
  };
}
