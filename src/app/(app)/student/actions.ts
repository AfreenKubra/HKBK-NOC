"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { runAction, unwrap, UserError, type ActionState } from "@/lib/action";
import { requireRole } from "@/lib/auth";
import { linkStudent } from "@/lib/college";
import { storeCondonationDocument } from "@/lib/documents";
import { sendPendingEmails } from "@/lib/notify";
import { loadStudentRequest } from "@/lib/student";
import { createServiceClient } from "@/lib/supabase/service";

function changed(requestId: string) {
  revalidatePath("/student");
  after(() => sendPendingEmails({ requestId, limit: 5 }));
}

export async function findMyUsn(): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("student");
    if (!(await linkStudent(user.id))) throw new UserError(`${user.email} is not in the student list yet. Ask your class teacher to have the admin add it.`);
    revalidatePath("/student");
    return "Found you.";
  });
}

export async function apply(): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("student");
    changed(unwrap(await createServiceClient().rpc("submit_application", { p_student: user.id })));
    return "Checked.";
  });
}

export async function uploadCondonation(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("student");
    const { request } = await loadStudentRequest(user);
    if (request?.status !== "condonation_pending" || request.condonation_doc_path) {
      throw new UserError("This request is not waiting for a condonation document.");
    }
    const path = await storeCondonationDocument(request.id, form.get("document"));
    unwrap(
      await createServiceClient().rpc("submit_condonation", { p_request: request.id, p_student: user.id, p_doc_path: path }),
    );
    changed(request.id);
    return "Sent to your class teacher.";
  });
}

export async function answerHold(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("student");
    const { request, approvals } = await loadStudentRequest(user);
    const approval = approvals.find((a) => a.id === form.get("approval") && a.decision === "hold");
    if (!request || !approval) throw new UserError("This hold has already been answered.");
    const file = form.get("document");
    const replaces = approval.stage.startsWith("condonation") && file instanceof File && file.size > 0;
    unwrap(
      await createServiceClient().rpc("answer_hold", {
        p_approval: approval.id,
        p_student: user.id,
        p_response: String(form.get("response") ?? "").slice(0, 1000),
        p_doc_path: replaces ? await storeCondonationDocument(request.id, file) : null,
      }),
    );
    changed(request.id);
    return "Sent back.";
  });
}
