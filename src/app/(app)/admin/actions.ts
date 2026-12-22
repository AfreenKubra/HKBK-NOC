"use server";

import { revalidatePath } from "next/cache";
import { runAction, unwrap, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth";
import type { Section } from "@/lib/roster";
import { listTabs, readSection } from "@/lib/sheets/client";
import { approverEmails, parseSection } from "@/lib/sheets/parse";
import { parseSheetId } from "@/lib/sheet-id";
import { createServiceClient } from "@/lib/supabase/service";
import { isCollegeEmail, normalizeEmail } from "@/lib/usn";

/** Reads both sheets, refuses them if anything is wrong, and gives their approvers the staff role. */
async function validateSheets(section: Pick<Section, "sheet_id" | "contacts_sheet_id" | "department">, adminEmail: string) {
  // The statement of attendance is a file of its own each time, with a single tab.
  const [[sheetTab], tabs] = await Promise.all([listTabs(section.sheet_id), listTabs(section.contacts_sheet_id)]);
  const missing = ["Students", "Faculty"].filter((tab) => !tabs.includes(tab));
  if (missing.length > 0) {
    throw new UserError(`The contacts sheet has no tab named ${missing.join(" or ")}. Its tabs are: ${tabs.join(", ")}.`);
  }
  const hasElectives = tabs.includes("Electives");
  const { sheet: parsed, issues, withoutContact } = parseSection(
    await readSection({ ...section, sheet_tab: sheetTab, has_electives: hasElectives }),
  );
  if (issues.length > 0) {
    throw new UserError(`The sheets have ${issues.length} problem${issues.length === 1 ? "" : "s"}. Fix and try again:`, issues.map((i) => i.message));
  }

  const service = createServiceClient();
  const emails = approverEmails(parsed);
  const existing: { email: string; role: string }[] =
    unwrap(await service.from("staff_roles").select("email, role").in("email", emails)) ?? [];
  const cannotApprove = existing.filter((row) => !["staff", "hod", "admin"].includes(row.role));
  if (cannotApprove.length > 0) {
    throw new UserError(
      "These approvers hold a role that may not approve NOCs. Change their role or use another address:",
      cannotApprove.map((row) => `${row.email} (${row.role})`),
    );
  }
  const known = new Set(existing.map((row) => row.email));
  const added = emails.filter((email) => !known.has(email));
  if (added.length > 0) {
    unwrap(
      await service
        .from("staff_roles")
        .insert(added.map((email) => ({ email, role: "staff", department: section.department, assigned_by: adminEmail }))),
    );
    await audit(adminEmail, "staff added from sheet", added.join(", "));
  }
  const left = withoutContact.length > 0 ? ` Not in the contacts sheet, so unable to apply: ${withoutContact.join(", ")}.` : "";
  return {
    checked: { sheet_tab: sheetTab, has_electives: hasElectives, validated_at: new Date().toISOString() },
    summary: `${parsed.students.length} students, ${parsed.subjects.length} subjects and labs, ${added.length} new staff added.${left}`,
  };
}

export async function registerSection(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("admin");
    const text = (name: string) => String(form.get(name) ?? "").trim();
    const section = {
      department: text("department").toUpperCase(),
      semester: Number(text("semester")),
      name: text("name").toUpperCase(),
      sheet_id: parseSheetId(text("sheet")),
      contacts_sheet_id: parseSheetId(text("contacts")),
    };
    if (!section.department || !section.name) throw new UserError("Fill in the department and section.");
    if (!Number.isInteger(section.semester) || section.semester < 1 || section.semester > 8) {
      throw new UserError("Semester must be from 1 to 8.");
    }
    const { sheet_id, contacts_sheet_id } = section;
    if (!sheet_id || !contacts_sheet_id) throw new UserError("Paste the addresses of both Google Sheets.");

    const { checked, summary } = await validateSheets({ ...section, sheet_id, contacts_sheet_id }, user.email);
    const result = await createServiceClient()
      .from("sections")
      .insert({ ...section, ...checked });
    if (result.error?.code === "23505") throw new UserError("This section or this sheet is already registered.");
    unwrap(result);
    await audit(user.email, "section registered", `${section.department} ${section.semester}${section.name}`);
    revalidatePath("/admin");
    return `Registered. ${summary}`;
  });
}

/** Checks a section again, with a newer attendance sheet if one is given. */
export async function recheckSection(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(async () => {
    const user = await requireRole("admin");
    const service = createServiceClient();
    const section = unwrap(await service.from("sections").select().eq("id", form.get("id")).single()) as Section;
    const address = String(form.get("sheet") ?? "").trim();
    const sheetId = address ? parseSheetId(address) : section.sheet_id;
    if (!sheetId) throw new UserError("Paste the address of the new attendance sheet.");
    const { checked, summary } = await validateSheets({ ...section, sheet_id: sheetId }, user.email);
    const result = await service.from("sections").update({ ...checked, sheet_id: sheetId }).eq("id", section.id);
    if (result.error?.code === "23505") throw new UserError("Another section already uses this sheet.");
    unwrap(result);
    if (sheetId !== section.sheet_id) {
      await audit(user.email, "attendance sheet changed", `${section.department} ${section.semester}${section.name}`);
    }
    revalidatePath("/admin");
    return `No problems. ${summary}`;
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
