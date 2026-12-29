import { currentStage, isCondonation, nextSteps, STAGE_ROLE } from "../workflow";
import { STATUS_LABEL, type Approval, type ExamWindow, type NocRequest } from "../types";
import { redact } from "./redact";

export interface StudentContext {
  request: NocRequest | null;
  approvals: Approval[];
  window: ExamWindow | null;
  names: (string | null)[];
}

/** The four read-only tools. They only ever see the signed-in student's own data. */
export function createTools({ request, approvals, window, names }: StudentContext): Record<string, () => object> {
  const clean = (text: string) => redact(text, names);
  return {
    get_my_noc_status() {
      if (!request) return { applied: false };
      const stage = currentStage(approvals);
      const open = !["ineligible", "rejected", "approved", "hall_ticket_issued"].includes(request.status);
      return {
        applied: true,
        status: STATUS_LABEL[request.status],
        waiting_on: open && stage ? (isCondonation(stage) ? "class teacher or HOD" : STAGE_ROLE[stage]) : null,
        subjects_waiting:
          stage === "subject" ? approvals.filter((a) => a.stage === "subject" && a.decision === "pending").map((a) => a.subject_code) : [],
        reasons: approvals
          .filter((a) => a.decision === "hold" || a.decision === "rejected")
          .map((a) => ({ from: STAGE_ROLE[a.stage], subject: a.subject_code, decision: a.decision, reason: clean(a.reason ?? "") })),
      };
    },
    get_my_eligibility() {
      if (!request) return { checked: false, note: "Fees and attendance are checked when the student presses Apply." };
      return {
        checked: true,
        fees_cleared: request.fees_cleared,
        attendance_percent: request.attendance_pct,
        attendance_needed: request.attendance_threshold,
        condonation_minimum: request.condonation_floor,
        condonation_needed: request.attendance_pct < request.attendance_threshold,
      };
    },
    get_open_window() {
      return window ? { open: true, name: clean(window.name), closes_at: window.closes_at } : { open: false };
    },
    get_next_steps() {
      return { steps: nextSteps(request, approvals, window).map(clean) };
    },
  };
}
