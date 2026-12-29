"use server";

import { revalidatePath } from "next/cache";
import { runAction, unwrap, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { managedDepartment, requireRole } from "@/lib/auth";
import { loadSections, sectionName } from "@/lib/college";
import { plural } from "@/lib/format";
import { parseStudents } from "@/lib/import";
import { createServiceClient } from "@/lib/supabase/service";

export async function importStudents(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("hod");
    const own = managedDepartment(user);
    const department = own ?? String(form.get("department") ?? "").trim().toUpperCase();
    if (!department) throw new UserError("Enter the department.");
    const { rows, problems } = parseStudents(String(form.get("rows") ?? ""));
    if (problems.length > 0) throw new UserError("Nothing was saved. Fix these first:", problems);
    if (rows.length === 0) throw new UserError("Paste at least one student.");
    if (own) await refuseOtherDepartments(own, rows.map((row) => row.usn));
    const { new_sections } = unwrap(
      await createServiceClient().rpc("import_students", { p_actor: user.email, p_department: department, p_rows: rows }),
    ) as { new_sections: string | null };
    revalidatePath("/admin", "layout");
    return `${plural(rows.length, "student")} saved.${new_sections ? ` New sections: ${new_sections}.` : ""}`;
  });
}

/** An HOD may not take or change another department's students. */
async function refuseOtherDepartments(own: string, usns: string[]) {
  const others = unwrap(
    await createServiceClient()
      .from("students")
      .select("usn, sections!students_section_id_fkey!inner(department)")
      .in("usn", usns)
      .neq("sections.department", own),
  );
  if (others && others.length > 0) {
    throw new UserError(`These students are in another department: ${others.map((s) => s.usn).join(", ")}. Ask the admin.`);
  }
}

/** Sets the mentor, moves, or removes the ticked students, depending on the button pressed. */
export async function changeStudents(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("hod");
    const usns = form.getAll("usn").map(String);
    if (usns.length === 0) throw new UserError("Tick at least one student.");
    const own = managedDepartment(user);
    if (own) await refuseOtherDepartments(own, usns);
    const students = createServiceClient().from("students");
    const change = form.get("change");
    let done: string;
    if (change === "mentor") {
      const mentor = String(form.get("mentor") ?? "");
      if (!mentor) throw new UserError("Choose a mentor.");
      unwrap(await students.update({ mentor_email: mentor }).in("usn", usns));
      done = `mentor set to ${mentor}`;
    } else if (change === "move") {
      const section = (await loadSections(own)).find((s) => s.id === form.get("section"));
      if (!section) throw new UserError("Choose a section.");
      unwrap(await students.update({ section_id: section.id }).in("usn", usns));
      done = `moved to ${sectionName(section)}`;
    } else if (change === "remove") {
      unwrap(await students.delete().in("usn", usns));
      done = "removed";
    } else {
      throw new UserError("Choose what to change.");
    }
    await audit(user.email, `students ${done}`, usns.join(", "));
    revalidatePath("/admin", "layout");
    return `${plural(usns.length, "student")}: ${done}.`;
  });
}
