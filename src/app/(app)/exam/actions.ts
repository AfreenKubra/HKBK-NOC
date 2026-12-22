"use server";

import { revalidatePath } from "next/cache";
import { runAction, unwrap, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth";
import { formatDateTime, istInputToDate } from "@/lib/format";
import { createServiceClient } from "@/lib/supabase/service";

/** 23P01 is the database refusing two windows that overlap. */
function checkOverlap(error: { code?: string } | null) {
  if (error?.code === "23P01") throw new UserError("Another window is open during these dates. Close or change that one first.");
}

export async function createWindow(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("exam");
    const name = String(form.get("name") ?? "").trim();
    const opens = istInputToDate(String(form.get("opens_at")));
    const closes = istInputToDate(String(form.get("closes_at")));
    if (!name || !opens || !closes) throw new UserError("Fill in the name and both dates.");
    if (closes <= opens) throw new UserError("The closing time must be after the opening time.");
    if (closes <= new Date()) throw new UserError("The closing time has already passed.");
    const result = await createServiceClient()
      .from("exam_windows")
      .insert({ name, opens_at: opens.toISOString(), closes_at: closes.toISOString(), created_by: user.email });
    checkOverlap(result.error);
    unwrap(result);
    await audit(user.email, "window created", `${name}: ${formatDateTime(opens.toISOString())} to ${formatDateTime(closes.toISOString())}`);
    revalidatePath("/exam");
    return "Window saved.";
  });
}

export async function changeClosing(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("exam");
    const service = createServiceClient();
    const window = unwrap(await service.from("exam_windows").select().eq("id", form.get("id")).single());
    const closes = form.get("close") === "now" ? new Date() : istInputToDate(String(form.get("closes_at")));
    if (!closes) throw new UserError("Enter a closing time.");
    if (closes <= new Date(window.opens_at)) throw new UserError("The closing time must be after the opening time.");
    const result = await service.from("exam_windows").update({ closes_at: closes.toISOString() }).eq("id", window.id);
    checkOverlap(result.error);
    unwrap(result);
    await audit(user.email, "window closing time changed", `${window.name}: ${formatDateTime(closes.toISOString())}`);
    revalidatePath("/exam");
    return `Closes ${formatDateTime(closes.toISOString())}.`;
  });
}
