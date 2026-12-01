import { BookingItem, EventItem, HoldItem, ReconciliationReport, User } from './types';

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

export function listEvents() {
  return request<{ events: EventItem[] }>('/api/events');
}

export function createEvent(input: {
  name: string;
  description: string;
  venue: string;
  event_date: string;
  capacity: number;
}) {
  return request<{ event: EventItem }>('/api/events', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function reconcileEvent(eventId: string) {
  return request<ReconciliationReport>(`/api/events/${eventId}/reconcile`);
}

export function placeHold(eventId: string, seats: number) {
  return request<{ hold: HoldItem }>(`/api/events/${eventId}/holds`, {
    method: 'POST',
    body: JSON.stringify({ seats }),
  });
}

export function confirmHold(holdId: string, idempotencyKey: string) {
  return request<{ booking: BookingItem; hold: HoldItem }>(`/api/holds/${holdId}/confirm`, {
    method: 'POST',
    headers: {
      'Idempotency-Key': idempotencyKey,
    },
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
