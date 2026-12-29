"use server";

import { revalidatePath } from "next/cache";
import { runAction, unwrap, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { managedDepartment, requireRole } from "@/lib/auth";
import { loadSections, sectionName } from "@/lib/college";
import { isSemester, parseStaff } from "@/lib/import";
import { createServiceClient } from "@/lib/supabase/service";
import { isCollegeEmail, normalizeEmail } from "@/lib/usn";

export async function addSection(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("hod");
    const text = (name: string) => String(form.get(name) ?? "").trim().toUpperCase();
    const section = { department: managedDepartment(user) ?? text("department"), semester: Number(text("semester")), name: text("name") };
    if (!section.department || !section.name) throw new UserError("Fill in the department and section.");
    if (!isSemester(section.semester)) throw new UserError("Semester must be from 1 to 8.");
    const result = await createServiceClient().from("sections").insert(section);
    if (result.error?.code === "23505") throw new UserError("This section already exists.");
    unwrap(result);
    await audit(user.email, "section added", sectionName(section));
    revalidatePath("/admin", "layout");
    return `${sectionName(section)} added.`;
  });
}

export async function removeSection(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("hod");
    const section = (await loadSections(managedDepartment(user))).find((s) => s.id === form.get("id"));
    if (!section) throw new UserError("This section is not in your department.");
    const result = await createServiceClient().from("sections").delete().eq("id", section.id).select().single();
    if (result.error?.code === "23503") throw new UserError("This section still has students. Move or remove them first.");
    await audit(user.email, "section removed", sectionName(unwrap(result)));
    revalidatePath("/admin", "layout");
    return "Removed.";
  });
}

export async function saveSettings(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("admin");
    const threshold = Number(form.get("attendance_threshold") || NaN);
    const floor = Number(form.get("condonation_floor") || NaN);
    if (!(threshold >= 0 && threshold <= 100 && floor >= 0 && floor <= threshold)) {
      throw new UserError("Enter percentages from 0 to 100, with the condonation minimum no higher than the attendance needed.");
    }
    unwrap(
      await createServiceClient()
        .from("settings")
        .update({
          attendance_threshold: threshold,
          condonation_floor: floor,
          updated_by: user.email,
          updated_at: new Date().toISOString(),
        })
        .eq("id", true),
    );
    await audit(user.email, "settings changed", `attendance ${threshold}%, condonation from ${floor}%`);
    revalidatePath("/admin");
    return "Saved. This applies to new applications.";
  });
}

const ROLES = ["staff", "hod", "accounts", "exam", "admin"];

export async function assignRole(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("admin");
    const email = normalizeEmail(String(form.get("email") ?? ""));
    const name = String(form.get("name") ?? "").trim();
    const role = String(form.get("role"));
    const department = String(form.get("department") ?? "").trim().toUpperCase() || null;
    if (!isCollegeEmail(email)) throw new UserError("The email must end in @hkbk.edu.in.");
    if (!ROLES.includes(role)) throw new UserError("Choose a role.");
    if (role === "hod" && !department) throw new UserError("Enter the HOD's department.");
    if (email === user.email && role !== "admin") throw new UserError("You cannot take the admin role away from yourself.");
    const service = createServiceClient();
    // A staff role opens other students' records. An admin already sees them all.
    if (role !== "admin" && unwrap(await service.from("students").select("usn").eq("email", email).maybeSingle())) {
      throw new UserError(`${email} is in the student list, so it cannot be ${role}.`);
    }
    const result = await service
      .from("staff_roles")
      .upsert({ email, ...(name && { name }), role, department, assigned_by: user.email, assigned_at: new Date().toISOString() });
    if (result.error?.code === "23505") {
      throw new UserError(`${department} already has an HOD. Change that person's role first.`);
    }
    unwrap(result);
    await audit(user.email, "role assigned", `${email}: ${role}${department ? ` (${department})` : ""}`);
    revalidatePath("/admin/roles");
    return `${email} is now ${role}.`;
  });
}

export async function importStaff(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("hod");
    const { rows, problems } = parseStaff(String(form.get("rows") ?? ""));
    if (problems.length > 0) throw new UserError("Nothing was saved. Fix these first:", problems);
    if (rows.length === 0) throw new UserError("Paste at least one person.");
    const department = managedDepartment(user) ?? (String(form.get("department") ?? "").trim().toUpperCase() || null);
    unwrap(await createServiceClient().rpc("import_staff", { p_actor: user.email, p_department: department, p_rows: rows }));
    revalidatePath("/admin", "layout");
    return `${rows.length} saved.`;
  });
}

export async function removeRole(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("hod");
    const email = String(form.get("email"));
    if (email === user.email) throw new UserError("You cannot remove your own role.");
    let removal = createServiceClient().from("staff_roles").delete().eq("email", email);
    // An HOD manages teachers only. Other roles are the admin's.
    const department = managedDepartment(user);
    if (department) removal = removal.eq("role", "staff").eq("department", department);
    if (unwrap(await removal.select())?.length === 0) throw new UserError("Only the admin can remove this person.");
    await audit(user.email, "role removed", email);
    revalidatePath("/admin/roles");
    return "Removed.";
  });
}
