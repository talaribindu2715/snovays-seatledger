import {
  BookingItem,
  CheckInResultItem,
  EventItem,
  HoldItem,
  OrganizerAnalyticsSummary,
  ReconciliationReport,
  SeatLayoutMode,
  SeatSlotItem,
  StressTestReport,
  User,
  WaitlistEntryItem,
} from './types';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { message: text };
    }
  }

  if (!res.ok) {
    throw new ApiError(
      res.status,
      typeof data.error === 'string' ? data.error : 'REQUEST_FAILED',
      typeof data.message === 'string' ? data.message : `Request failed with status ${res.status}`
    );
  }

  return data as T;
}

export function signup(input: { email: string; name: string; password: string }) {
  return request<{ user: User }>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function login(input: { email: string; password: string }) {
  return request<{ user: User }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function logout() {
  return request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
}

export function getMe() {
  return request<{ user: User }>('/api/auth/me');
}

export function getAuthProviders() {
  return request<{ google: boolean; googleQuick?: boolean }>('/api/auth/providers');
}

export function loginWithGoogleQuick(input: { email: string; name?: string }) {
  return request<{ user: User }>('/api/auth/google-quick', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function listEvents() {
  return request<{ events: EventItem[] }>('/api/events');
}

export function createEvent(input: {
  name: string;
  description: string;
  venue: string;
  city?: string;
  category?: string;
  price_inr?: number;
  event_date: string;
  capacity: number;
  boarding_points?: string[];
  dropping_points?: string[];
  image_url?: string;
}) {
  return request<{ event: EventItem }>('/api/events', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function getEventSeats(eventId: string) {
  return request<{
    event: EventItem;
    layout_mode: SeatLayoutMode;
    layout_title: string;
    seats: SeatSlotItem[];
  }>(`/api/events/${eventId}/seats`);
}

export function reconcileEvent(eventId: string) {
  return request<ReconciliationReport>(`/api/events/${eventId}/reconcile`);
}

export function updateEventLiveStatus(eventId: string, stageIndex: number | null) {
  return request<{ event: EventItem }>(`/api/events/${eventId}/live-status`, {
    method: 'PATCH',
    body: JSON.stringify({ stage_index: stageIndex }),
  });
}

export function placeHold(
  eventId: string,
  seats: number,
  seatLabels?: string[],
  travelPoints?: { boardingPoint?: string; droppingPoint?: string }
) {
  const payload: Record<string, unknown> = { seats };
  if (seatLabels && seatLabels.length > 0) {
    payload.seat_labels = seatLabels;
  }
  if (travelPoints?.boardingPoint) {
    payload.boarding_point = travelPoints.boardingPoint;
  }
  if (travelPoints?.droppingPoint) {
    payload.dropping_point = travelPoints.droppingPoint;
  }
  return request<{ hold: HoldItem }>(`/api/events/${eventId}/holds`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function confirmHold(
  holdId: string,
  idempotencyKey: string,
  checkout?: {
    promoCode?: string;
    paymentMethod?: string;
    addonIds?: string[];
    boardingPoint?: string;
    droppingPoint?: string;
  }
) {
  return request<{ booking: BookingItem; hold: HoldItem }>(`/api/holds/${holdId}/confirm`, {
    method: 'POST',
    headers: {
      'Idempotency-Key': idempotencyKey,
    },
    body: checkout
      ? JSON.stringify({
          promo_code: checkout.promoCode || undefined,
          payment_method: checkout.paymentMethod || undefined,
          addon_ids: checkout.addonIds && checkout.addonIds.length > 0 ? checkout.addonIds : undefined,
          boarding_point: checkout.boardingPoint || undefined,
          dropping_point: checkout.droppingPoint || undefined,
        })
      : undefined,
  });
}

export function checkInPass(ticketCode: string) {
  return request<CheckInResultItem>('/api/checkin', {
    method: 'POST',
    body: JSON.stringify({ ticket_code: ticketCode }),
  });
}

export function cancelHold(holdId: string) {
  return request<{ hold: HoldItem }>(`/api/holds/${holdId}/cancel`, {
    method: 'POST',
  });
}

export function cancelBooking(bookingId: string) {
  return request<{ booking: BookingItem }>(`/api/bookings/${bookingId}/cancel`, {
    method: 'POST',
  });
}

export function getMyBookings() {
  return request<{ holds: HoldItem[]; bookings: BookingItem[] }>('/api/my-bookings');
}

export function transferPass(bookingId: string, recipientEmail: string) {
  return request<{
    booking: BookingItem;
    recipient: { id: string; name: string; email: string };
  }>(`/api/bookings/${bookingId}/transfer`, {
    method: 'POST',
    body: JSON.stringify({ recipient_email: recipientEmail }),
  });
}

export function joinWaitlist(eventId: string, seatsRequested = 1) {
  return request<{ entry: WaitlistEntryItem; already_waiting: boolean }>(
    `/api/events/${eventId}/waitlist`,
    {
      method: 'POST',
      body: JSON.stringify({ seats_requested: seatsRequested }),
    }
  );
}

export function getMyWaitlist() {
  return request<{ waitlist: WaitlistEntryItem[] }>('/api/my-waitlist');
}

export function dismissWaitlist(waitlistId: string) {
  return request<{ ok: boolean }>(`/api/waitlist/${waitlistId}`, {
    method: 'DELETE',
  });
}

export function getOrganizerAnalytics() {
  return request<OrganizerAnalyticsSummary>('/api/organizer/analytics');
}

export async function downloadAttendeesCsv(eventId: string): Promise<void> {
  const res = await fetch(`/api/events/${eventId}/attendees.csv`, {
    credentials: 'include',
  });
  if (!res.ok) {
    let message = `CSV export failed (${res.status})`;
    try {
      const data = (await res.json()) as { message?: string };
      if (data.message) message = data.message;
    } catch {
      // ignore non-json error
    }
    throw new ApiError(res.status, 'CSV_EXPORT_FAILED', message);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = /filename="([^"]+)"/.exec(disposition);
  const filename = match ? match[1] : `eventra-attendees-${eventId.slice(0, 8)}.csv`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function runEventStressTest(
  eventId: string,
  options?: { concurrency?: number; seats_per_request?: number; auto_release?: boolean }
) {
  return request<StressTestReport>(`/api/events/${eventId}/stress-test`, {
    method: 'POST',
    body: JSON.stringify({
      concurrency: options?.concurrency ?? 25,
      seats_per_request: options?.seats_per_request ?? 1,
      auto_release: options?.auto_release ?? true,
    }),
  });
}
