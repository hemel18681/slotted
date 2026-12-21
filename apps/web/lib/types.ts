/** Shapes the API returns. Kept by hand: small enough that a code generator isn't worth it. */

export type Role = 'owner' | 'staff';
export type BookingStatus = 'confirmed' | 'cancelled' | 'completed' | 'no_show';

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface Business {
  name: string;
  tagline: string | null;
  timezone: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  currency: string;
  cancelCutoffMin: number;
  maxAdvanceDays: number;
  demoInbox: boolean;
}

export interface Settings extends Omit<Business, 'demoInbox'> {
  slotIntervalMin: number;
  minNoticeMin: number;
  reminderOffsetsMin: number[];
}

export interface PublicPerson {
  id: string;
  name: string;
  color: string;
  bio: string | null;
}

export interface PublicService {
  id: string;
  name: string;
  description: string | null;
  durationMin: number;
  priceCents: number | null;
  staff: PublicPerson[];
}

export interface Slot {
  start: string;
  end: string;
  staffIds: string[];
}

export interface Availability {
  timezone: string;
  staff: { id: string; name: string; color: string }[];
  days: { date: string; slots: Slot[]; closed?: string }[];
}

export interface CustomerBooking {
  status: BookingStatus;
  startsAt: string;
  endsAt: string;
  service: { id: string; name: string; priceCents: number | null };
  staff: { id: string; name: string };
  customer: { name: string; email: string | null };
  note: string | null;
  canChange: boolean;
  cancelCutoffMin: number;
  business: { name: string; timezone: string; phone: string | null; email: string | null; address: string | null; currency: string };
}

export interface Booking {
  id: string;
  status: BookingStatus;
  source: 'online' | 'staff';
  startsAt: string;
  endsAt: string;
  serviceId: string;
  serviceName: string;
  priceCents: number | null;
  staffId: string;
  staffName: string;
  staffColor: string;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string | null;
  note: string | null;
  cancelReason: string | null;
}

export interface BookingDetail {
  booking: Booking;
  events: { type: string; actor: string; at: string; staffName: string | null; detail: Record<string, unknown> }[];
  emails: { kind: string; status: string; dueAt: string; sentAt: string | null; attempts: number; lastError: string | null }[];
  manageUrl: string;
}

export interface Summary {
  confirmed: number;
  cancelled: number;
  completed: number;
  noShow: number;
  bookedValueCents: number;
}

export interface Service {
  id: string;
  name: string;
  description: string | null;
  durationMin: number;
  bufferBeforeMin: number;
  bufferAfterMin: number;
  priceCents: number | null;
  active: boolean;
  sort: number;
  staffIds: string[];
}

export interface Member {
  id: string;
  name: string;
  email: string | null;
  role: Role;
  color: string;
  bio: string | null;
  bookable: boolean;
  active: boolean;
  canSignIn: boolean;
  serviceIds: string[];
  hours: { weekday: number; startMin: number; endMin: number }[];
  timeOff: { id: string; startsAt: string; endsAt: string; reason: string | null }[];
}
