"use server";

import { revalidatePath } from "next/cache";
import { runAction, unwrap, UserError, type ActionState } from "@/lib/action";
import { readAttendance, readCredits } from "@/lib/attendance";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth";
import { sectionName } from "@/lib/college";
import { plural } from "@/lib/format";
import { createServiceClient } from "@/lib/supabase/service";

export async function saveAttendance(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("staff", "hod");
    const { rows, problems } = readAttendance(form);
    if (problems.length > 0) throw new UserError("Nothing was saved. Fix these first:", problems);
    // The database checks that this subject is the person's own.
    unwrap(await createServiceClient().rpc("save_attendance", { p_allotment: form.get("id"), p_actor: user.email, p_rows: rows }));
    revalidatePath("/teach", "layout");
    const empty = rows.filter((row) => row.enrolled && row.held === null).length;
    return empty > 0 ? `Saved. Still empty: ${plural(empty, "student")}, who cannot apply yet.` : "Saved.";
  });
}

export async function saveCredits(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("staff", "hod");
    const service = createServiceClient();
    const section = unwrap(await service.from("sections").select().eq("id", form.get("id")).maybeSingle());
    if (!section || (user.role !== "admin" && section.class_teacher_email !== user.email)) {
      throw new UserError("Only the class teacher can add credit.");
    }
    const { rows, problems } = readCredits(form);
    if (problems.length > 0) throw new UserError("Nothing was saved. Fix these first:", problems);
    const students = unwrap(await service.from("students").select("usn").eq("section_id", section.id)) ?? [];
    const own = new Set(students.map((s) => s.usn));
    const changed = rows.filter((row) => own.has(row.usn));
    const updated_at = new Date().toISOString();
    unwrap(
      await service
        .from("attendance_credits")
        .upsert(changed.map((row) => ({ ...row, section_id: section.id, updated_by: user.email, updated_at }))),
    );
    const given = changed.filter((row) => row.medical + row.sports + row.events > 0);
    await audit(
      user.email,
      "attendance credit saved",
      `${sectionName(section)}: ${given.map((r) => `${r.usn} ${r.medical}/${r.sports}/${r.events}`).join(", ") || "none"}`,
    );
    revalidatePath("/teach", "layout");
    return "Saved.";
  });
}
