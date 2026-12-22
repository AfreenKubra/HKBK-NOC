"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { runAction, unwrap, UserError, type ActionState } from "@/lib/action";
import { requireRole } from "@/lib/auth";
import { sendPendingEmails } from "@/lib/notify";
import { createServiceClient } from "@/lib/supabase/service";

const DONE = { approved: "Approved.", hold: "Put on hold. The student has been told why.", rejected: "Rejected. The student has been told why." };

export async function decide(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("staff", "hod");
    const decision = String(form.get("decision"));
    if (!(decision in DONE)) throw new UserError("Choose approve, reject or hold.");
    unwrap(
      await createServiceClient().rpc("decide_approval", {
        p_approval: form.get("approval"),
        p_actor: user.email,
        p_decision: decision,
        p_reason: String(form.get("reason") ?? "").slice(0, 500),
      }),
    );
    const requestId = String(form.get("request"));
    after(() => sendPendingEmails({ requestId, limit: 5 }));
    revalidatePath("/inbox");
    return DONE[decision as keyof typeof DONE];
  });
}

export async function approveSelected(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("staff", "hod");
    const ids = form.getAll("approval").map(String).slice(0, 100);
    if (ids.length === 0) throw new UserError("Select at least one student.");
    const service = createServiceClient();
    // Each approval stands alone: one that has just been decided must not undo the rest.
    const failures: string[] = [];
    for (let i = 0; i < ids.length; i += 10) {
      const results = await Promise.all(
        ids.slice(i, i + 10).map((id) =>
          service.rpc("decide_approval", { p_approval: id, p_actor: user.email, p_decision: "approved", p_reason: null }),
        ),
      );
      for (const { error } of results) {
        if (error && error.code !== "NOC01") console.error("Bulk approval failed", error);
        if (error) failures.push(error.code === "NOC01" ? error.message : "Something went wrong. Try again.");
      }
    }
    after(() => sendPendingEmails({ limit: 40 }));
    revalidatePath("/inbox");
    const approved = ids.length - failures.length;
    if (failures.length > 0) {
      throw new UserError(`${approved} approved, ${failures.length} not approved:`, [...new Set(failures)]);
    }
    return `${approved} approved.`;
  });
}
