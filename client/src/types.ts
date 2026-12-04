export interface User {
  id: string;
  email: string;
  name: string;
}

export interface SelectedAddonItem {
  id: string;
  name: string;
  price_inr: number;
}

export interface EventItem {
  id: string;
  organizer_id: string;
  organizer_name: string;
  name: string;
  description: string;
  venue: string;
  city: string;
  category: string;
  price_inr: number;
  event_date: string;
  capacity: number;
  boarding_points?: string[];
  dropping_points?: string[];
  live_stage?: string | null;
  image_url?: string | null;
  active_holds: number;
  confirmed_bookings: number;
  available_seats: number;
  created_at: string;
}

export type SeatLayoutMode = 'cinema' | 'bus' | 'concert' | 'workshop' | 'sports';

export interface SeatSlotItem {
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
  status: 'AVAILABLE' | 'HELD' | 'BOOKED';
}

export interface HoldItem {
  id: string;
  event_id: string;
  user_id: string;
  seats: number;
  seat_labels?: string[];
  seat_display_labels?: string[];
  computed_subtotal_inr?: number;
  boarding_point?: string | null;
  dropping_point?: string | null;
  status: 'ACTIVE' | 'CONFIRMED' | 'CANCELLED' | 'EXPIRED';
  expires_at: string;
  created_at: string;
  updated_at: string;
  event_name: string;
  event_venue: string;
  event_city?: string;
  event_category?: string;
  event_price_inr?: number;
  event_date: string;
}

export interface BookingItem {
  id: string;
  event_id: string;
  user_id: string;
  hold_id: string;
  hold_created_at?: string | null;
  seats: number;
  seat_labels?: string[];
  seat_display_labels?: string[];
  addons_json?: SelectedAddonItem[];
  addons_inr?: number;
  boarding_point?: string | null;
  dropping_point?: string | null;
  transferred_from_email?: string | null;
  promo_code?: string | null;
  discount_inr?: number;
  total_paid_inr?: number;
  payment_method?: string;
  ticket_code?: string | null;
  checked_in_at?: string | null;
  status: 'CONFIRMED' | 'CANCELLED';
  created_at: string;
  updated_at: string;
  event_name: string;
  event_venue: string;
  event_city?: string;
  event_category?: string;
  event_price_inr?: number;
  event_date: string;
  attendee_name?: string;
  attendee_email?: string;
}

export interface WaitlistEntryItem {
  id: string;
  event_id: string;
  user_id: string;
  seats_requested: number;
  status: 'WAITING' | 'NOTIFIED' | 'FULFILLED';
  created_at: string;
  updated_at: string;
  event_name: string;
  event_venue: string;
  event_city: string;
  event_date: string;
  available_seats: number;
}

export interface OrganizerEventAnalytics {
  event_id: string;
  name: string;
  category: string;
  venue: string;
  city: string;
  event_date: string;
  price_inr: number;
  capacity: number;
  confirmed_bookings: number;
  active_holds: number;
  available_seats: number;
  occupancy_pct: number;
  ticket_revenue_inr: number;
  addons_revenue_inr: number;
  total_revenue_inr: number;
  waitlist_waiting: number;
  waitlist_notified: number;
  checked_in_count: number;
}

export interface OrganizerAnalyticsSummary {
  total_events: number;
  total_capacity: number;
  total_confirmed_seats: number;
  overall_occupancy_pct: number;
  total_revenue_inr: number;
  total_addons_revenue_inr: number;
  active_waitlist_count: number;
  checked_in_passes: number;
  events: OrganizerEventAnalytics[];
}

export interface StressTestWorkerResult {
  request_index: number;
  outcome: 'WON' | 'REJECTED';
  http_status: number;
  duration_ms: number;
  seats_requested: number;
  hold_id?: string;
  code: string;
  message: string;
}

export interface StressTestReport {
  event_id: string;
  event_name: string;
  capacity: number;
  before_available: number;
  seats_per_request: number;
  total_requests: number;
  winners_count: number;
  rejected_count: number;
  seats_captured: number;
  peak_active_holds: number;
  peak_confirmed_bookings: number;
  peak_available_seats: number;
  oversold_seats: number;
  zero_oversell_verified: boolean;
  auto_released: boolean;
  total_elapsed_ms: number;
  results: StressTestWorkerResult[];
}

export interface CheckInResultItem {
  booking_id: string;
  event_id: string;
  event_name: string;
  event_venue: string;
  event_city: string;
  event_date: string;
  attendee_name: string;
  attendee_email: string;
  seats: number;
  seat_labels: string[];
  ticket_code: string;
  checked_in_at: string;
  status: 'CHECKED_IN';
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
