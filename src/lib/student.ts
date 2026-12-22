import "server-only";
import { unwrap } from "./action";
import type { User } from "./auth";
import { createUserClient } from "./supabase/server";
import { STAGES, type Approval, type ExamWindow, type NocRequest } from "./types";

export function sortApprovals(approvals: Approval[]): Approval[] {
  return [...approvals].sort(
    (a, b) =>
      STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage) || (a.subject_code ?? "").localeCompare(b.subject_code ?? ""),
  );
}

/** The student's request for the open window, or their latest one when none is open. */
export async function loadStudentRequest(user: User): Promise<{
  window: ExamWindow | null;
  requestWindow: ExamWindow | null;
  request: NocRequest | null;
  approvals: Approval[];
}> {
  const supabase = await createUserClient();
  const now = new Date().toISOString();
  const window = unwrap(
    await supabase.from("exam_windows").select("id, name, opens_at, closes_at").lte("opens_at", now).gt("closes_at", now).maybeSingle(),
  ) as ExamWindow | null;

  let query = supabase
    .from("noc_requests")
    .select("*, exam_windows(id, name, opens_at, closes_at), approvals(*)")
    .eq("student_id", user.id);
  if (window) query = query.eq("window_id", window.id);
  const row = unwrap(await query.order("created_at", { ascending: false }).limit(1).maybeSingle()) as
    | (NocRequest & { exam_windows: ExamWindow; approvals: Approval[] })
    | null;
  if (!row) return { window, requestWindow: null, request: null, approvals: [] };
  const { exam_windows: requestWindow, approvals, ...request } = row;
  return { window, requestWindow, request, approvals: sortApprovals(approvals) };
}
