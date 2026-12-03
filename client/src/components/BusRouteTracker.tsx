import React, { useEffect, useState } from 'react';
import { BusStopPoint, buildBusRouteInfo } from '../busRoutes';
import { formatTicketCode } from './Icons';

interface Point {
  x: number;
  y: number;
}

// Two smooth cubic Bezier segments forming the stylized NH corridor across SVG viewBox(0..740, 0..220)
const SEG1: [Point, Point, Point, Point] = [
  { x: 64, y: 158 },
  { x: 148, y: 54 },
  { x: 255, y: 176 },
  { x: 370, y: 112 },
];

const SEG2: [Point, Point, Point, Point] = [
  { x: 370, y: 112 },
  { x: 472, y: 52 },
  { x: 576, y: 162 },
  { x: 676, y: 74 },
];

const FULL_ROUTE_PATH = `M ${SEG1[0].x} ${SEG1[0].y} C ${SEG1[1].x} ${SEG1[1].y}, ${SEG1[2].x} ${SEG1[2].y}, ${SEG1[3].x} ${SEG1[3].y} C ${SEG2[1].x} ${SEG2[1].y}, ${SEG2[2].x} ${SEG2[2].y}, ${SEG2[3].x} ${SEG2[3].y}`;

function evalCubic(pts: [Point, Point, Point, Point], u: number): Point {
  const mu = 1 - u;
  const a = mu * mu * mu;
  const b = 3 * mu * mu * u;
  const c = 3 * mu * u * u;
  const d = u * u * u;
  return {
    x: a * pts[0].x + b * pts[1].x + c * pts[2].x + d * pts[3].x,
    y: a * pts[0].y + b * pts[1].y + c * pts[2].y + d * pts[3].y,
  };
}

function pointOnHighway(t: number): Point {
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped <= 0.5) {
    return evalCubic(SEG1, clamped * 2);
  }
  return evalCubic(SEG2, (clamped - 0.5) * 2);
}

function buildPartialPolyline(t: number): string {
  const steps = 40;
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped <= 0) return '';
  const pts: string[] = [];
  const count = Math.max(2, Math.round(steps * clamped));
  for (let i = 0; i <= count; i++) {
    const u = (i / count) * clamped;
    const p = pointOnHighway(u);
    pts.push(`${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`);
  }
  return pts.join(' ');
}

export interface BusRouteTrackerProps {
  eventName: string;
  city?: string;
  venue?: string;
  eventDate: string;
  liveStage?: string | null;
  boardingPoint?: string | null;
  droppingPoint?: string | null;
  seatLabels?: string[];
  ticketCode?: string | null;
  bookingId?: string;
}

export function BusRouteTracker({
  eventName,
  city,
  venue,
  eventDate,
  liveStage,
  boardingPoint,
  droppingPoint,
  seatLabels,
  ticketCode,
  bookingId,
}: BusRouteTrackerProps) {
  const route = buildBusRouteInfo({
    name: eventName,
    city,
    venue,
    event_date: eventDate,
    boarding_point: boardingPoint,
    dropping_point: droppingPoint,
    live_stage: liveStage,
  });

  const [progressPct, setProgressPct] = useState<number>(route.defaultProgressPct);
  const [simulating, setSimulating] = useState<boolean>(false);

  useEffect(() => {
    setProgressPct(route.defaultProgressPct);
    setSimulating(false);
  }, [eventName, route.defaultProgressPct]);

  useEffect(() => {
    if (!simulating) return;
    const timer = setInterval(() => {
      setProgressPct((prev) => {
        if (prev >= 100) {
          setSimulating(false);
          return 100;
        }
        return Math.min(100, prev + 1.5);
      });
    }, 120);
    return () => clearInterval(timer);
  }, [simulating]);

  const normalizedT = progressPct / 100;
  const busPos = pointOnHighway(normalizedT);
  const completedPath = buildPartialPolyline(normalizedT);

  const coveredKm = Math.round(route.totalDistanceKm * normalizedT);
  const remainingKm = Math.max(0, route.totalDistanceKm - coveredKm);

  const nextStop: BusStopPoint =
    route.stops.find((s) => s.t > normalizedT + 0.005) ?? route.stops[route.stops.length - 1];

  const speedKmh =
    progressPct <= 0 || progressPct >= 100
      ? 0
      : Math.round(62 + Math.sin(normalizedT * Math.PI * 3) * 5);

  const etaMinutes = Math.round((remainingKm / 64) * 60);
  const etaHours = Math.floor(etaMinutes / 60);
  const etaMinsRem = etaMinutes % 60;
  const etaText =
    remainingKm <= 0
      ? `Arrived • ${route.stops[route.stops.length - 1].timeLabel}`
      : `${etaHours > 0 ? `${etaHours}h ` : ''}${etaMinsRem}m left • ETA ${
          route.stops[route.stops.length - 1].timeLabel
        }`;

  function handleAdvanceNextStop() {
    setSimulating(false);
    const next = route.stops.find((s) => s.t * 100 > progressPct + 1);
    if (next) {
      setProgressPct(Math.round(next.t * 100));
    } else {
      setProgressPct(0);
    }
  }

  const formattedCode = ticketCode || bookingId ? formatTicketCode(ticketCode, bookingId) : '';

  return (
    <div className="sl-bus-tracker-card">
      <div className="sl-row-between" style={{ marginBottom: 10 }}>
        <div>
          <div className="sl-actions" style={{ gap: 6 }}>
            <span className="sl-pill sl-pill-mint">LIVE GPS TRACKING</span>
            <span className="sl-pill sl-pill-purple">{route.corridorLabel}</span>
            {formattedCode && (
              <span className="sl-pill sl-pill-amber" style={{ fontFamily: 'monospace' }}>
                {formattedCode}
              </span>
            )}
          </div>
          <h4 style={{ margin: '6px 0 0', fontSize: '1rem', color: 'var(--navy)' }}>
            {eventName}
          </h4>
        </div>

        <div className="sl-actions">
          <button
            type="button"
            className={`sl-btn ${simulating ? 'sl-btn-coral' : 'sl-btn-primary'}`}
            style={{ padding: '7px 12px', fontSize: '0.8rem' }}
            onClick={() => {
              if (progressPct >= 100) setProgressPct(0);
              setSimulating((v) => !v);
            }}
          >
            {simulating
              ? 'Pause Simulation'
              : progressPct >= 100
                ? 'Replay Bus Journey'
                : 'Simulate Bus Movement'}
          </button>
          <button
            type="button"
            className="sl-btn sl-btn-ghost"
            style={{ padding: '7px 12px', fontSize: '0.8rem' }}
            onClick={handleAdvanceNextStop}
          >
            {progressPct >= 100 ? 'Restart Route' : 'Advance Next Stop'}
          </button>
        </div>
      </div>

      {(boardingPoint || droppingPoint || (seatLabels && seatLabels.length > 0)) && (
        <div className="sl-bus-trip-chips">
          {boardingPoint && (
            <span className="sl-trip-chip sl-trip-boarding">
              <strong>Boarding:</strong> {boardingPoint}
            </span>
          )}
          {droppingPoint && (
            <span className="sl-trip-chip sl-trip-dropping">
              <strong>Dropping:</strong> {droppingPoint}
            </span>
          )}
          {seatLabels && seatLabels.length > 0 && (
            <span className="sl-trip-chip">
              <strong>Seat(s):</strong> {seatLabels.join(', ')}
            </span>
          )}
        </div>
      )}

      {/* Stylized Highway SVG Route Canvas */}
      <div className="sl-route-canvas-wrap">
        <svg
          viewBox="0 0 740 225"
          className="sl-route-svg"
          role="img"
          aria-label={`Live route map from ${route.originName} to ${route.destinationName}`}
        >
          <defs>
            <linearGradient id="eventraRouteGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#10B981" />
              <stop offset="55%" stopColor="#8B5CF6" />
              <stop offset="100%" stopColor="#EC4899" />
            </linearGradient>
            <linearGradient id="eventraMapBg" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#0D0A1A" />
              <stop offset="50%" stopColor="#130E26" />
              <stop offset="100%" stopColor="#1B1233" />
            </linearGradient>
          </defs>

          <rect x="0" y="0" width="740" height="225" rx="16" fill="url(#eventraMapBg)" />

          {/* Subtle Cartographic Grid Lines */}
          <g stroke="#8B5CF6" strokeOpacity="0.14" strokeWidth="1">
            <line x1="0" y1="56" x2="740" y2="56" />
            <line x1="0" y1="112" x2="740" y2="112" />
            <line x1="0" y1="168" x2="740" y2="168" />
            <line x1="148" y1="0" x2="148" y2="225" />
            <line x1="296" y1="0" x2="296" y2="225" />
            <line x1="444" y1="0" x2="444" y2="225" />
            <line x1="592" y1="0" x2="592" y2="225" />
          </g>

          {/* Highway Corridor Shadow & Upcoming Dashed Line */}
          <path
            d={FULL_ROUTE_PATH}
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="12"
            strokeLinecap="round"
          />
          <path
            d={FULL_ROUTE_PATH}
            fill="none"
            stroke="#64748B"
            strokeWidth="3.5"
            strokeDasharray="7 7"
            strokeLinecap="round"
          />

          {/* Completed Active Route Line */}
          {completedPath && (
            <path
              d={completedPath}
              fill="none"
              stroke="url(#eventraRouteGrad)"
              strokeWidth="5"
              strokeLinecap="round"
            />
          )}

          {/* Highway Stop Pins */}
          {route.stops.map((stop, idx) => {
            const p = pointOnHighway(stop.t);
            const passed = normalizedT >= stop.t;
            const isUserBoarding = idx === route.boardingStopIdx;
            const isUserDropping = idx === route.droppingStopIdx;
            const labelAbove = idx % 2 === 1;
            const labelY = labelAbove ? p.y - 22 : p.y + 26;
            const timeY = labelAbove ? p.y - 10 : p.y + 38;

            const fillColor = isUserBoarding
              ? '#10B981'
              : isUserDropping
                ? '#EC4899'
                : passed
                  ? '#8B5CF6'
                  : '#1E1B38';
            const strokeColor = isUserBoarding
              ? '#34D399'
              : isUserDropping
                ? '#F472B6'
                : passed
                  ? '#C4B5FD'
                  : '#64748B';

            return (
              <g key={stop.id}>
                {(isUserBoarding || isUserDropping) && (
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r="11"
                    fill={isUserBoarding ? '#16C79A' : '#FB7185'}
                    fillOpacity="0.25"
                  />
                )}
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={isUserBoarding || isUserDropping ? 7 : 5.5}
                  fill={fillColor}
                  stroke={strokeColor}
                  strokeWidth="2.5"
                />
                {isUserBoarding && (
                  <g>
                    <rect x={p.x - 28} y={p.y - 43} width="56" height="14" rx="7" fill="#059669" />
                    <text
                      x={p.x}
                      y={p.y - 33.5}
                      textAnchor="middle"
                      fontSize="7.5"
                      fontWeight="800"
                      fill="#FFFFFF"
                    >
                      BOARDING
                    </text>
                  </g>
                )}
                {isUserDropping && (
                  <g>
                    <rect x={p.x - 28} y={p.y - 43} width="56" height="14" rx="7" fill="#E11D48" />
                    <text
                      x={p.x}
                      y={p.y - 33.5}
                      textAnchor="middle"
                      fontSize="7.5"
                      fontWeight="800"
                      fill="#FFFFFF"
                    >
                      DROPPING
                    </text>
                  </g>
                )}
                <text
                  x={p.x}
                  y={labelY}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="700"
                  fill="#F8FAFC"
                >
                  {stop.shortName}
                </text>
                <text
                  x={p.x}
                  y={timeY}
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="600"
                  fill="#94A3B8"
                >
                  {stop.timeLabel}
                </text>
              </g>
            );
          })}

          {/* Animated Live Bus GPS Marker */}
          <g transform={`translate(${busPos.x.toFixed(1)}, ${busPos.y.toFixed(1)})`}>
            <circle r="19" fill="#6C3BDF" fillOpacity="0.22" className="sl-bus-gps-pulse" />
            <circle r="13" fill="#4F46E5" stroke="#FFFFFF" strokeWidth="2.5" />
            <rect x="-7" y="-5" width="14" height="9" rx="2.5" fill="#FFFFFF" />
            <rect x="-5" y="-3.5" width="4" height="3.5" rx="0.8" fill="#4F46E5" />
            <rect x="0.5" y="-3.5" width="4.5" height="3.5" rx="0.8" fill="#4F46E5" />
            <circle cx="-4" cy="5" r="1.6" fill="#FFB547" />
            <circle cx="4" cy="5" r="1.6" fill="#FFB547" />
          </g>
        </svg>
      </div>

      {/* Interactive Slider */}
      <div className="sl-bus-slider-row">
        <span className="sl-mono">0 km</span>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(progressPct)}
          aria-label="Bus route progress simulator"
          onChange={(e) => {
            setSimulating(false);
            setProgressPct(Number(e.target.value));
          }}
          style={{ flex: 1 }}
        />
        <span className="sl-mono">{route.totalDistanceKm} km</span>
      </div>

      {/* Telemetry Readouts */}
      <div className="sl-bus-telemetry-grid">
        <div>
          <span>Live Speed</span>
          <strong>{speedKmh > 0 ? `${speedKmh} km/h` : progressPct >= 100 ? 'Parked' : 'Boarding'}</strong>
        </div>
        <div>
          <span>Next Stop</span>
          <strong>
            {progressPct >= 100 ? 'Final Terminal' : `${nextStop.shortName} (${nextStop.timeLabel})`}
          </strong>
        </div>
        <div>
          <span>Distance Remaining</span>
          <strong>{remainingKm} km left</strong>
        </div>
        <div>
          <span>Estimated Arrival</span>
          <strong>{etaText}</strong>
        </div>
      </div>

      {/* Full Stop Timeline List */}
      <div className="sl-bus-stops-list">
        {route.stops.map((stop, idx) => {
          const passed = normalizedT >= stop.t;
          const isBoarding = idx === route.boardingStopIdx;
          const isDropping = idx === route.droppingStopIdx;
          return (
            <div
              key={stop.id}
              className={`sl-bus-stop-row ${passed ? 'sl-bus-stop-passed' : ''}`}
            >
              <div className="sl-actions" style={{ gap: 8 }}>
                <span className={`sl-stop-dot ${passed ? 'sl-stop-dot-passed' : ''}`} />
                <strong style={{ fontSize: '0.84rem' }}>{stop.name}</strong>
                {isBoarding && <span className="sl-pill sl-pill-mint">Boarding Point</span>}
                {isDropping && <span className="sl-pill sl-pill-coral">Dropping Point</span>}
              </div>
              <div className="sl-mono">
                {stop.timeLabel} • {stop.distanceKm} km
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface BusMiniRouteStripProps {
  eventName: string;
  city?: string;
  venue?: string;
  eventDate: string;
  liveStage?: string | null;
  onViewRoute: () => void;
}

export function BusMiniRouteStrip({
  eventName,
  city,
  venue,
  eventDate,
  liveStage,
  onViewRoute,
}: BusMiniRouteStripProps) {
  const route = buildBusRouteInfo({
    name: eventName,
    city,
    venue,
    event_date: eventDate,
    live_stage: liveStage,
  });

  return (
    <div className="sl-mini-route-strip">
      <div className="sl-mini-route-text">
        <span>{route.originName}</span>
        <span className="sl-mini-route-line">── 🚌 ──</span>
        <span>{route.destinationName}</span>
        <span className="sl-pill sl-pill-cat" style={{ fontSize: '0.68rem', padding: '1px 7px' }}>
          {route.stops.length} Stops • {route.totalDistanceKm} km
        </span>
      </div>
      <button type="button" className="sl-live-ctrl-btn" onClick={onViewRoute}>
        View Route
      </button>
    </div>
  );
}

interface BusRouteModalProps extends BusRouteTrackerProps {
  onClose: () => void;
}

export function BusRouteModal({ onClose, ...trackerProps }: BusRouteModalProps) {
  return (
    <div
      className="sl-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="sl-wide-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bus-route-modal-title"
      >
        <div className="sl-google-modal-header">
          <strong id="bus-route-modal-title">Live Bus Route Map &amp; GPS Tracker</strong>
          <button
            type="button"
            className="sl-modal-close"
            aria-label="Close bus route map"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <div className="sl-google-modal-body">
          <BusRouteTracker {...trackerProps} />
        </div>
      </div>
    </div>
  );
}
