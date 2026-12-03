export type UserRole = 'ATTENDEE' | 'ORGANIZER' | 'ADMIN';
export type EventCategory = 'Tech' | 'Cultural' | 'Workshop' | 'Sports';
export type EventStatus = 'DRAFT' | 'PUBLISHED' | 'CANCELLED';
export type BookingStatus = 'CONFIRMED' | 'CANCELLED' | 'TRANSFERRED' | 'CHECKED_IN';
export type TransferStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface AuthUser {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  is_active: boolean;
}

export interface EventRecord {
  id: string;
  organizer_id: string;
  organizer_name?: string;
  title: string;
  slug: string;
  description: string;
  category: EventCategory;
  venue: string;
  event_date: string;
  total_capacity: number;
  available_capacity: number;
  max_per_user: number;
  pass_label: string;
  status: EventStatus;
  created_at: string;
  updated_at: string;
}

export interface BookingRecord {
  id: string;
  event_id: string;
  user_id: string;
  pass_code: string;
  quantity: number;
  status: BookingStatus;
  checked_in_at: string | null;
  checked_in_by: string | null;
  created_at: string;
  updated_at: string;
}
