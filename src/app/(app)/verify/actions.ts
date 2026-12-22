"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { runAction, unwrap, type ActionState } from "@/lib/action";
import { requireRole } from "@/lib/auth";
import { sendPendingEmails } from "@/lib/notify";
import { createServiceClient } from "@/lib/supabase/service";

export async function issueHallTicket(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("exam");
    const requestId = String(form.get("request"));
    unwrap(await createServiceClient().rpc("issue_hall_ticket", { p_request: requestId, p_actor: user.email }));
    after(() => sendPendingEmails({ requestId, limit: 5 }));
    revalidatePath("/verify");
    return "Recorded.";
  });
}
