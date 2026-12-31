export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export interface ComplaintRow {
  assigned_to: string | null;
  category: string;
  description: string;
  due_on: string | null;
  flat_id: string;
  id: string;
  owner_id: string;
  priority: string;
  progress_update: string | null;
  reopen_requested: boolean;
  request_id: string;
  resolution_details: string | null;
  status: string;
  submitted_at: string;
  title: string;
  updated_at: string;
  voice_path?: string | null;
  voice_duration_sec?: number | null;
  voice_transcript?: string | null;
}

export interface ComplaintEventRow {
  actor_id: string;
  comment: string | null;
  complaint_id: string;
  event: string;
  id: string;
  occurred_at: string;
  previous_values: Json | null;
  proposal_id: string | null;
  proposed_values: Json | null;
  request_id: string | null;
  voice_path?: string | null;
  voice_duration_sec?: number | null;
}

export interface ChangeProposalRow {
  action: string;
  applied_values: Json | null;
  id: string;
  module: string;
  previous_values: Json | null;
  proposed_values: Json;
  record_key: string;
  review_comment: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  society_id: string | null;
  status: string;
  submitted_at: string;
  submitted_by: string;
  submitted_email: string;
}

export interface ComplaintNotificationRow {
  created_at: string;
  email_accepted_at: string | null;
  email_error: string | null;
  email_status: string;
  event_id: string;
  id: string;
  message: string;
  read_at: string | null;
  recipient_id: string;
}

export interface FlatRegistrationRow {
  aadhaar_number: string;
  created_at: string;
  flat_number: string;
  floor: string | null;
  house_tax_number: string | null;
  id: string;
  members_count?: number | null;
  mobile: string;
  occupancy: string;
  owner_email: string | null;
  owner_name: string;
  parking_slot: string | null;
  society_id: string;
  status: string;
  tenant_email?: string | null;
  tenant_name: string | null;
  tenant_phone: string | null;
  vehicle_numbers: string | null;
  vehicle_type: string | null;
}

export interface MaintenanceRateRow {
  approved_by: string | null;
  created_at: string;
  due_day: number;
  effective_month: string;
  fy_start_month: number;
  id: string;
  monthly_amount: number;
  society_id: string;
}

export interface MaintenanceBillRow {
  amount: number;
  bill_month: string;
  created_at: string;
  due_date: string;
  flat_id: string;
  id: string;
}

export interface SocietySettingsRow {
  due_day: number;
  effective_month: string;
  fy_start_month: number;
  id: boolean;
  monthly_amount: number;
  payee_name: string;
  payment_notifications: boolean;
  reminder_frequency: string;
  reminder_method: string;
  reminder_start_day: number;
  reminder_time: string;
  reminder_timezone: string;
  reminders_enabled: boolean;
  society_id: string;
  society_name: string;
  updated_at: string;
  upi_id: string;
}
