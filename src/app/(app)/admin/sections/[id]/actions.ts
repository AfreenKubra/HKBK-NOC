"use server";

import { revalidatePath } from "next/cache";
import { runAction, unwrap, UserError, type ActionState } from "@/lib/action";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth";
import { approverEmails, cleanContacts, facultyToContact, pasteStudents, type Contacts } from "@/lib/contacts";
import { readStatement, type Section } from "@/lib/roster";
import { nameKey, type Statement } from "@/lib/sheets/parse";
import { createServiceClient } from "@/lib/supabase/service";
import { progress } from "../../progress";

type Change = (current: Contacts, statement: Statement) => { contacts: Contacts; note?: string };

/** Applies a change to a section's contacts, checks the result, and makes its approvers staff. */
async function save(form: FormData, change: Change): Promise<string> {
  const user = await requireRole("admin");
  const service = createServiceClient();
  const section = unwrap(await service.from("sections").select().eq("id", form.get("id")).single()) as Section;
  const statement = await readStatement(section);
  const labels = new Map([
    ...facultyToContact(statement).map(({ key, label }) => [key, label] as const),
    ...statement.students.map((s) => [nameKey(s.name), s.name] as const),
  ]);
  const changed = change(section.contacts, statement);
  // A name that a newer sheet dropped or respelled has no row on the page, so it could never be corrected there.
  const listed = <T,>(entries: Record<string, T>) => Object.fromEntries(Object.entries(entries).filter(([key]) => labels.has(key)));
  const { contacts, problems } = cleanContacts(
    { faculty: listed(changed.contacts.faculty), students: listed(changed.contacts.students) },
    (key) => labels.get(key) ?? key,
  );
  if (problems.length > 0) throw new UserError("Nothing was saved. Fix these first:", problems);

  const approvers = approverEmails(contacts);
  const roles = new Map(
    (unwrap(await service.from("staff_roles").select("email, role").in("email", approvers)) ?? []).map((r) => [r.email, r.role]),
  );
  const cannotApprove = approvers.filter((email) => ["accounts", "exam"].includes(roles.get(email)));
  if (cannotApprove.length > 0) {
    throw new UserError("Nothing was saved. These hold a role that may not approve NOCs:", cannotApprove);
  }
  // Approving needs a staff role, which a student must never get. An admin has more than that already.
  const students = new Set(Object.values(contacts.students).map((s) => s.email));
  const both = approvers.filter((email) => students.has(email) && roles.get(email) !== "admin");
  if (both.length > 0) throw new UserError("Nothing was saved. These are given both as a student and as an approver:", both);

  const added = approvers.filter((email) => !roles.has(email));
  if (added.length > 0) {
    unwrap(
      await service
        .from("staff_roles")
        .insert(added.map((email) => ({ email, role: "staff", department: section.department, assigned_by: user.email }))),
    );
    await audit(user.email, "staff added from section", added.join(", "));
  }
  unwrap(await service.from("sections").update({ contacts }).eq("id", section.id));
  await audit(user.email, "section contacts changed", `${section.department} ${section.semester}${section.name}`);
  revalidatePath(`/admin/sections/${section.id}`);
  return ["Saved.", changed.note, progress(statement, contacts)].filter(Boolean).join(" ");
}

export async function saveFaculty(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(() =>
    save(form, (current) => {
      const emails = form.getAll("email").map(String);
      const typed = Object.fromEntries(form.getAll("key").map((key, i) => [String(key), emails[i] ?? ""]));
      return { contacts: { ...current, faculty: { ...current.faculty, ...typed } } };
    }),
  );
}

export async function saveStudents(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(() =>
    save(form, (current) => {
      const [usns, emails, mentors] = ["usn", "email", "mentor"].map((name) => form.getAll(name).map(String));
      const shared = String(form.get("shared_mentor") ?? "").trim();
      const students = { ...current.students };
      form.getAll("key").forEach((key, i) => {
        const started = usns[i].trim() || emails[i].trim();
        students[String(key)] = {
          usn: usns[i],
          email: emails[i],
          mentorEmail: mentors[i].trim() || (started ? shared : ""),
        };
      });
      return { contacts: { ...current, students } };
    }),
  );
}

export async function importStudents(_: ActionState, form: FormData): Promise<ActionState> {
  return runAction(() =>
    save(form, (current, statement) => {
      const known = new Set(statement.students.map((s) => nameKey(s.name)));
      const { students, count, unknown } = pasteStudents(String(form.get("rows") ?? ""), current.students, known);
      if (unknown.length > 0) throw new UserError("Nothing was saved. These names are not in the attendance sheet:", unknown);
      if (count === 0) throw new UserError("Paste rows copied from a spreadsheet, starting with the student's name.");
      return { contacts: { ...current, students }, note: `${count} rows read.` };
    }),
  );
}
