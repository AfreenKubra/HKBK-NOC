"use server";

import { revalidatePath } from "next/cache";
import { runAction, unwrap, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth";
import { readStatement, type Section } from "@/lib/roster";
import { listTabs } from "@/lib/sheets/client";
import { progress } from "./progress";
import { parseSheetId } from "@/lib/sheet-id";
import { createServiceClient } from "@/lib/supabase/service";
import { isCollegeEmail, normalizeEmail } from "@/lib/usn";

/** Finds the sheet's first tab and refuses it if the layout cannot be read. */
async function checkSheet(address: string) {
  const sheetId = parseSheetId(address);
  if (!sheetId) throw new UserError("Paste the address of the attendance sheet.");
  const [sheetTab] = await listTabs(sheetId);
  const checked = { sheet_id: sheetId, sheet_tab: sheetTab, validated_at: new Date().toISOString() };
  return { checked, statement: await readStatement(checked) };
}

export async function registerSection(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("admin");
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const section = {
      department: text("department").toUpperCase(),
      semester: Number(text("semester")),
      name: text("name").toUpperCase(),
    };
    if (!section.department || !section.name) throw new UserError("Fill in the department and section.");
    if (!Number.isInteger(section.semester) || section.semester < 1 || section.semester > 8) {
      throw new UserError("Semester must be from 1 to 8.");
    }
    const { checked, statement } = await checkSheet(text("sheet"));
    const result = await createServiceClient().from("sections").insert({ ...section, ...checked });
    if (result.error?.code === "23505") throw new UserError("This section or this sheet is already registered.");
    unwrap(result);
    await audit(user.email, "section registered", `${section.department} ${section.semester}${section.name}`);
    revalidatePath("/admin");
    return `Registered with ${statement.students.length} students and ${statement.subjects.length} subjects and labs. Next, press Add emails below.`;
  });
}

/** Checks a section's sheet again, or moves it to a newer sheet if one is given. Contacts stay. */
export async function recheckSection(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("admin");
    const service = createServiceClient();
    const section = unwrap(await service.from("sections").select().eq("id", form.get("id")).single()) as Section;
    const { checked, statement } = await checkSheet(String(form.get("sheet") ?? "").trim() || section.sheet_id);
    const result = await service.from("sections").update(checked).eq("id", section.id);
    if (result.error?.code === "23505") throw new UserError("Another section already uses this sheet.");
    unwrap(result);
    if (checked.sheet_id !== section.sheet_id) {
      await audit(user.email, "attendance sheet changed", `${section.department} ${section.semester}${section.name}`);
    }
    revalidatePath("/admin");
    return `The sheet is fine. ${progress(statement, section.contacts)}`;
  });
}

export async function removeSection(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("admin");
    const section = unwrap(
      await createServiceClient().from("sections").delete().eq("id", form.get("id")).select().single(),
    ) as Section;
    await audit(user.email, "section removed", `${section.department} ${section.semester}${section.name}`);
    revalidatePath("/admin");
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
    const role = String(form.get("role"));
    const department = String(form.get("department") ?? "").trim().toUpperCase() || null;
    if (!isCollegeEmail(email)) throw new UserError("The email must end in @hkbk.edu.in.");
    if (!ROLES.includes(role)) throw new UserError("Choose a role.");
    if (role === "hod" && !department) throw new UserError("Enter the HOD's department.");
    if (email === user.email && role !== "admin") throw new UserError("You cannot take the admin role away from yourself.");
    const result = await createServiceClient()
      .from("staff_roles")
      .upsert({ email, role, department, assigned_by: user.email, assigned_at: new Date().toISOString() });
    if (result.error?.code === "23505") {
      throw new UserError(`${department} already has an HOD. Change that person's role first.`);
    }
    unwrap(result);
    await audit(user.email, "role assigned", `${email}: ${role}${department ? ` (${department})` : ""}`);
    revalidatePath("/admin/roles");
    return `${email} is now ${role}.`;
  });
}

export async function removeRole(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("admin");
    const email = String(form.get("email"));
    if (email === user.email) throw new UserError("You cannot remove your own admin role.");
    unwrap(await createServiceClient().from("staff_roles").delete().eq("email", email));
    await audit(user.email, "role removed", email);
    revalidatePath("/admin/roles");
    return "Removed.";
  });
}
