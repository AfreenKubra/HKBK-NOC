export type Role = "student" | "staff" | "hod" | "accounts" | "exam" | "admin";

export type RequestStatus =
  | "ineligible"
  | "condonation_pending"
  | "pending_subject"
  | "pending_class"
  | "pending_mentor"
  | "pending_hod"
  | "on_hold"
  | "rejected"
  | "approved"
  | "hall_ticket_issued";

/** In approval order, matching the approval_stage enum in the database. */
export const STAGES = ["condonation_class", "condonation_hod", "subject", "class", "mentor", "hod"] as const;
export type Stage = (typeof STAGES)[number];

export type Decision = "pending" | "approved" | "rejected" | "hold";

export interface NocRequest {
  id: string;
  noc_number: string | null;
  student_id: string;
  window_id: string;
  status: RequestStatus;
  student_name: string;
  usn: string;
  department: string;
  semester: number;
  section_name: string;
  attendance_pct: number;
  attendance_threshold: number;
  condonation_floor: number;
  fees_cleared: boolean;
  condonation_doc_path: string | null;
  created_at: string;
  issued_at: string | null;
  hall_ticket_issued_at: string | null;
  hall_ticket_issued_by: string | null;
}

export interface Approval {
  id: string;
  request_id: string;
  stage: Stage;
  subject_code: string | null;
  subject_name: string | null;
  approver_name: string | null;
  approver_email: string;
  decision: Decision;
  reason: string | null;
  student_response: string | null;
  decided_at: string | null;
  /** Differs from approver_email when an admin decided in their place. */
  decided_by: string | null;
}

export interface ExamWindow {
  id: string;
  name: string;
  opens_at: string;
  closes_at: string;
}

export const STAGE_LABEL: Record<Stage, string> = {
  condonation_class: "Condonation, class teacher",
  condonation_hod: "Condonation, HOD",
  subject: "Subject teacher",
  class: "Class teacher",
  mentor: "Mentor",
  hod: "HOD",
};

export const STATUS_LABEL: Record<RequestStatus, string> = {
  ineligible: "Not eligible yet",
  condonation_pending: "Condonation in progress",
  pending_subject: "With subject teachers",
  pending_class: "With class teacher",
  pending_mentor: "With mentor",
  pending_hod: "With HOD",
  on_hold: "On hold",
  rejected: "Rejected",
  approved: "Approved",
  hall_ticket_issued: "Hall ticket issued",
};
