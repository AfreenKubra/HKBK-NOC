"use server";

import { revalidatePath } from "next/cache";
import { runAction, unwrap, UserError, type ActionState } from "@/lib/action";
import { managedDepartment, requireRole } from "@/lib/auth";
import { loadSections } from "@/lib/college";
import { readDetails } from "@/lib/import";
import { plural } from "@/lib/format";
import { createServiceClient } from "@/lib/supabase/service";

/** Saves the rows that were filled in and leaves the empty ones for later. */
export async function addDetails(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("hod");
    const own = (await loadSections(managedDepartment(user))).some((s) => s.id === form.get("id"));
    if (!own) throw new UserError("This section is not in your department.");
    const { faculty, students, problems } = readDetails(form);
    if (problems.length > 0) throw new UserError("Nothing was saved. Fix these first:", problems);
    if (faculty.length + students.length === 0) throw new UserError("Fill in at least one row.");
    unwrap(
      await createServiceClient().rpc("add_details", {
        p_actor: user.email, p_section: form.get("id"), p_faculty: faculty, p_students: students,
      }),
    );
    revalidatePath("/admin", "layout");
    return `Saved ${plural(faculty.length, "teacher")} and ${plural(students.length, "student")}.`;
  });
}
