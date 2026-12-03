export type UserRole = 'ATTENDEE' | 'ORGANIZER' | 'ADMIN';
export type EventStatus = 'DRAFT' | 'PUBLISHED' | 'CANCELLED';
export type BookingStatus = 'CONFIRMED' | 'CANCELLED' | 'TRANSFERRED';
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
  category: string;
  venue: string;
  event_date: string;
  total_capacity: number;
  available_capacity: number;
  max_per_user: number;
  pass_label: string;
  status: EventStatus;
  is_featured: boolean;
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

export interface PassTransferRecord {
  id: string;
  booking_id: string;
  from_user_id: string;
  to_user_email: string;
  to_user_id: string | null;
  status: TransferStatus;
  reviewed_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuditLogRecord {
  id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  metadata: Record<string, unknown>;
  created_at: string;
}
