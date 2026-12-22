"use server";

import { revalidatePath } from "next/cache";
import { runAction, unwrap, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { isUsn } from "@/lib/usn";

export async function markFees(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("accounts");
    const status = form.get("status");
    if (status !== "cleared" && status !== "due") throw new UserError("Choose cleared or due.");
    const usns = [...new Set(String(form.get("usns") ?? "").toUpperCase().split(/[\s,;]+/).filter(Boolean))];
    if (usns.length === 0) throw new UserError("Enter at least one USN.");
    if (usns.length > 1000) throw new UserError("Enter at most 1,000 USNs at a time.");
    const wrong = usns.filter((usn) => !isUsn(usn));
    if (wrong.length > 0) throw new UserError("Nothing was saved. These are not valid USNs:", wrong);

    const now = new Date().toISOString();
    unwrap(
      await createServiceClient()
        .from("fee_status")
        .upsert(usns.map((usn) => ({ usn, cleared: status === "cleared", updated_by: user.email, updated_at: now }))),
    );
    await audit(user.email, `fees marked ${status}`, usns.join(", "));
    revalidatePath("/accounts");
    return `${usns.length} marked as ${status}.`;
  });
}
