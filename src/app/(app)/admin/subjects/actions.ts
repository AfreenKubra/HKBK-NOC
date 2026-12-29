"use server";

import { revalidatePath } from "next/cache";
import { runAction, unwrap, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { managedDepartment, requireRole } from "@/lib/auth";
import { plural } from "@/lib/format";
import { isSemester, parseSubjects } from "@/lib/import";
import { createServiceClient } from "@/lib/supabase/service";

export async function saveSubjects(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("hod");
    const department = managedDepartment(user) ?? String(form.get("department") ?? "").trim().toUpperCase();
    const semester = Number(form.get("semester"));
    if (!department) throw new UserError("Enter the department.");
    if (!isSemester(semester)) throw new UserError("Choose a semester from 1 to 8.");
    const { rows, problems } = parseSubjects(String(form.get("rows") ?? ""));
    if (problems.length > 0) throw new UserError("Nothing was saved. Fix these first:", problems);
    if (rows.length === 0) throw new UserError("Write at least one subject.");
    unwrap(
      await createServiceClient()
        .from("subjects")
        .upsert(rows.map((row) => ({ ...row, department, semester })), { onConflict: "department,semester,code" }),
    );
    await audit(user.email, "subjects saved", `${department} semester ${semester}: ${rows.map((r) => r.code).join(", ")}`);
    revalidatePath("/admin", "layout");
    return `${plural(rows.length, "subject")} saved for semester ${semester}. Next, choose their teachers under Sections.`;
  });
}

export async function removeSubject(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("hod");
    let removal = createServiceClient().from("subjects").delete().eq("id", form.get("id"));
    const department = managedDepartment(user);
    if (department) removal = removal.eq("department", department);
    const subject = unwrap(await removal.select().maybeSingle());
    if (!subject) throw new UserError("This subject is not in your department.");
    await audit(user.email, "subject removed", `${subject.department} semester ${subject.semester}: ${subject.code} ${subject.name}`);
    revalidatePath("/admin", "layout");
    return "Removed.";
  });
}
