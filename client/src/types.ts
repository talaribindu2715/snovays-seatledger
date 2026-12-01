export interface User {
  id: string;
  email: string;
  name: string;
}

export interface EventItem {
  id: string;
  organizer_id: string;
  organizer_name: string;
  name: string;
  description: string;
  venue: string;
  event_date: string;
  capacity: number;
  active_holds: number;
  confirmed_bookings: number;
  available_seats: number;
  created_at: string;
}

export interface HoldItem {
  id: string;
  event_id: string;
  user_id: string;
  seats: number;
  status: 'ACTIVE' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED';
  expires_at: string;
  created_at: string;
  updated_at: string;
  event_name: string;
  event_venue: string;
  event_date: string;
}

export interface BookingItem {
  id: string;
  event_id: string;
  user_id: string;
  hold_id: string;
  seats: number;
  status: 'CONFIRMED' | 'CANCELLED';
  created_at: string;
  updated_at: string;
  event_name: string;
  event_venue: string;
  event_date: string;
}

export interface ReconciliationReport {
  event_id: string;
  event_name: string;
  capacity: number;
  active_holds: number;
  confirmed_bookings: number;
  available_seats: number;
  expired_holds: number;
  cancelled_holds: number;
  cancelled_bookings: number;
  reconciled: boolean;
  checked_at: string;
}
