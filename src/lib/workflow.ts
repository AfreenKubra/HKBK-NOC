import { STAGES, type Approval, type ExamWindow, type NocRequest, type Stage } from "./types";

export const isCondonation = (stage: Stage) => stage.startsWith("condonation");

/** True when it is this row's turn: the request is open and every earlier stage has approved. */
export function isReached(
  approval: Approval,
  all: Pick<Approval, "stage" | "decision">[],
  request: Pick<NocRequest, "status" | "condonation_doc_path">,
): boolean {
  if (["ineligible", "rejected", "approved", "hall_ticket_issued"].includes(request.status)) return false;
  // Either the class teacher or the HOD settles condonation, so neither waits for the other.
  if (isCondonation(approval.stage)) return request.condonation_doc_path !== null;
  const order = STAGES.indexOf(approval.stage);
  return all.every((other) => STAGES.indexOf(other.stage) >= order || other.decision === "approved");
}

/** The approver's name, saying so when an admin decided in their place. */
export function decidedBy(approval: Pick<Approval, "approver_name" | "approver_email" | "decided_at" | "decided_by">): string {
  const name = approval.approver_name || approval.approver_email;
  const byAdmin = approval.decided_at && approval.decided_by && approval.decided_by !== approval.approver_email;
  return byAdmin ? `Admin, for ${name}` : name;
}

/** The earliest stage that still has an undecided or held row. */
export function currentStage(approvals: Pick<Approval, "stage" | "decision">[]): Stage | null {
  return (
    STAGES.find((stage) => approvals.some((a) => a.stage === stage && a.decision !== "approved")) ?? null
  );
}

/** A request the student may submit again: nothing has been handed to an approver yet. */
export function canRecheck(request: Pick<NocRequest, "status" | "condonation_doc_path">): boolean {
  return (
    request.status === "ineligible" ||
    (request.status === "condonation_pending" && !request.condonation_doc_path)
  );
}

/** What the student has to do next. Shown on the status page and given to the chat agent. */
export function nextSteps(
  request: NocRequest | null,
  approvals: Approval[],
  window: Pick<ExamWindow, "closes_at"> | null,
): string[] {
  if (!request) {
    return window
      ? ["Press Apply. Your fees and attendance are checked straight away."]
      : ["Wait for the exam section to open an application window."];
  }
  const recheck = window
    ? "Press Check again before the window closes."
    : "The window has closed. Ask the exam section whether it will be extended.";

  switch (request.status) {
    case "ineligible": {
      const steps: string[] = [];
      if (!request.fees_cleared) steps.push("Clear your fee dues with the accounts section and ask them to mark you as cleared.");
      if (request.attendance_pct < request.condonation_floor) {
        steps.push(
          `Your attendance is ${request.attendance_pct}%, below the ${request.condonation_floor}% minimum for condonation. Speak to your class teacher.`,
        );
      }
      return [...steps, recheck];
    }
    case "condonation_pending":
      return request.condonation_doc_path
        ? ["Nothing to do. Your condonation request is with your class teacher and the HOD. Either of them can approve it."]
        : [`Upload a supporting document (PDF or JPG, up to 2 MB) for attendance below ${request.attendance_threshold}%.`];
    case "on_hold":
      return approvals
        .filter((a) => a.decision === "hold")
        .map((a) => {
          const who = a.stage === "subject" ? `${a.subject_code} subject teacher` : STAGE_ROLE[a.stage];
          return `Do what the ${who} asked, then reply to the hold: "${a.reason}"`;
        });
    case "rejected":
      return ["This request is closed. Speak to the approver who rejected it, or use the paper NOC."];
    case "approved":
      return ["Download your NOC and take it to the exam section to collect your hall ticket."];
    case "hall_ticket_issued":
      return ["Nothing to do. Your hall ticket has been issued."];
    default:
      return ["Nothing to do. You will be notified when it moves to the next step."];
  }
}

export const STAGE_ROLE: Record<Stage, string> = {
  condonation_class: "class teacher",
  condonation_hod: "HOD",
  subject: "subject teacher",
  class: "class teacher",
  mentor: "mentor",
  hod: "HOD",
};
