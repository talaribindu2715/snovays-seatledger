import React, { useState } from 'react';
import { ApiError, updateEventLiveStatus } from '../api';
import { resolveEventLiveStatus } from '../liveStatus';
import { BookingItem, EventItem } from '../types';
import { formatTicketCode } from './Icons';

interface EventLiveStatusPanelProps {
  event: EventItem;
  compact?: boolean;
  isOrganizer?: boolean;
  onEventUpdated?: (updated: EventItem) => void;
}

export function EventLiveStatusPanel({
  event,
  compact = false,
  isOrganizer = false,
  onEventUpdated,
}: EventLiveStatusPanelProps) {
  const [previewIdx, setPreviewIdx] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [stageError, setStageError] = useState<string | null>(null);

  const status = resolveEventLiveStatus(event, isOrganizer ? null : previewIdx);
  const isLiveNow = status.activeIndex === 2;
  const isDone = status.activeIndex === 3;

  async function handlePersistStage(nextIdx: number | null) {
    setBusy(true);
    setStageError(null);
    try {
      const res = await updateEventLiveStatus(event.id, nextIdx);
      onEventUpdated?.(res.event);
    } catch (err) {
      setStageError(err instanceof ApiError ? err.message : 'Failed to update stage');
    } finally {
      setBusy(false);
    }
  }

  function handleCyclePreview() {
    setPreviewIdx((prev) => {
      const current = prev ?? status.activeIndex;
      return current >= 3 ? null : current + 1;
    });
  }

  return (
    <div className={`sl-live-panel ${compact ? 'sl-live-panel-compact' : ''}`}>
      <div className="sl-live-header">
        <div className="sl-actions" style={{ gap: 6 }}>
          <span
            className={`sl-live-badge ${
              isLiveNow ? 'sl-live-badge-hot' : isDone ? 'sl-live-badge-done' : ''
            }`}
          >
            <i className="sl-live-dot" />
            {status.currentLabel}
          </span>
          <span className="sl-live-context">{status.contextBadge}</span>
          {status.routeSummary && <span className="sl-live-route">{status.routeSummary}</span>}
        </div>

        <div className="sl-actions" style={{ gap: 6 }}>
          {isOrganizer ? (
            <>
              <button
                type="button"
                className="sl-live-ctrl-btn"
                disabled={busy || status.activeIndex >= 3}
                onClick={() => void handlePersistStage(Math.min(3, status.activeIndex + 1))}
                title="Advance live event status stage"
              >
                {busy ? 'Saving...' : status.activeIndex >= 3 ? 'Final Stage' : 'Next Stage →'}
              </button>
              {status.isManualOverride && (
                <button
                  type="button"
                  className="sl-live-ctrl-btn"
                  disabled={busy}
                  onClick={() => void handlePersistStage(null)}
                  title="Return to automatic schedule-based stage"
                >
                  Auto
                </button>
              )}
            </>
          ) : (
            !compact && (
              <button
                type="button"
                className="sl-live-ctrl-btn"
                onClick={handleCyclePreview}
                title="Preview live event stages"
              >
                {previewIdx !== null ? 'Preview: Next / Auto' : 'Preview Stages'}
              </button>
            )
          )}
        </div>
      </div>

      {stageError && (
        <div style={{ color: '#fb7185', fontSize: '0.74rem', marginTop: 4 }}>{stageError}</div>
      )}

      <div className="sl-stage-track" aria-label="Event live progress stages">
        {status.stages.map((label, idx) => {
          const done = idx < status.activeIndex;
          const active = idx === status.activeIndex;
          return (
            <div
              key={label}
              className={`sl-stage-step ${done ? 'sl-stage-done' : ''} ${
                active ? 'sl-stage-active' : ''
              }`}
            >
              <div className="sl-stage-node">{done ? '✓' : idx + 1}</div>
              <span>{label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface PassLifecycleTrackerProps {
  booking: BookingItem;
  compact?: boolean;
}

function formatShortTimestamp(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function PassLifecycleTracker({ booking, compact = false }: PassLifecycleTrackerProps) {
  const formattedCode = formatTicketCode(booking.ticket_code, booking.id);
  const holdTime = formatShortTimestamp(booking.hold_created_at) ?? formatShortTimestamp(booking.created_at);
  const confirmedTime = formatShortTimestamp(booking.created_at);
  const checkedInTime = formatShortTimestamp(booking.checked_in_at);
  const isCancelled = booking.status === 'CANCELLED';
  const isCheckedIn = Boolean(booking.checked_in_at);

  const steps = [
    {
      label: 'Hold Locked',
      meta: holdTime ? `at ${holdTime}` : 'Locked',
      state: 'done' as const,
    },
    {
      label: isCancelled ? 'Cancelled' : 'Ticket Confirmed',
      meta: confirmedTime ? `at ${confirmedTime}` : 'Idempotent',
      state: isCancelled ? ('cancelled' as const) : ('done' as const),
    },
    {
      label: `Pass Ready (${formattedCode})`,
      meta: booking.transferred_from_email
        ? `Transferred`
        : isCancelled
          ? 'Voided'
          : 'QR Active',
      transferred: Boolean(booking.transferred_from_email),
      state: isCancelled ? ('cancelled' as const) : ('done' as const),
    },
    {
      label: 'Gate Checked-In',
      meta: isCheckedIn
        ? `at ${checkedInTime}`
        : isCancelled
          ? 'Inactive'
          : 'Pending scan',
      state: isCheckedIn ? ('done' as const) : isCancelled ? ('cancelled' as const) : ('active' as const),
    },
  ];

  return (
    <div className={`sl-lifecycle-wrap ${compact ? 'sl-lifecycle-compact' : ''}`}>
      <div className="sl-lifecycle-grid" aria-label="Pass lifecycle progress">
        {steps.map((step, idx) => (
          <div
            key={step.label}
            className={`sl-lifecycle-step sl-lifecycle-${step.state} ${
              step.transferred ? 'sl-lifecycle-transferred' : ''
            }`}
          >
            <div className="sl-lifecycle-head">
              <span className="sl-lifecycle-dot">
                {step.state === 'done' ? '✓' : step.state === 'cancelled' ? '×' : idx + 1}
              </span>
              <strong>{step.label}</strong>
            </div>
            <span className="sl-lifecycle-meta">
              {step.transferred ? `Transferred • From ${booking.transferred_from_email}` : step.meta}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
