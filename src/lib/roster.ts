import "server-only";
import { unwrap, UserError } from "./action";
import type { User } from "./auth";
import { facultyMissing, isComplete, subjectsWithEmails, CLASS_TEACHER, type Contacts, type StudentContact } from "./contacts";
import { readTab } from "./sheets/client";
import { nameKey, parseStatement, type Statement } from "./sheets/parse";
import { createServiceClient } from "./supabase/service";

export interface Section {
  id: string;
  department: string;
  semester: number;
  name: string;
  sheet_id: string;
  sheet_tab: string;
  contacts: Contacts;
}

/** Reads the attendance sheet now. Throws if its layout is not usable. */
export async function readStatement(section: Pick<Section, "sheet_id" | "sheet_tab">): Promise<Statement> {
  const { statement, issues } = parseStatement(await readTab(section));
  if (issues.length > 0) throw new UserError("The attendance sheet needs fixing first:", issues);
  return statement;
}

/** Finds the student's email in the newest section that has it, and stores their USN and section. */
export async function linkStudent(user: Pick<User, "id" | "email">): Promise<{ section: Section; key: string; contact: StudentContact } | null> {
  const service = createServiceClient();
  const sections: Section[] = unwrap(await service.from("sections").select().order("created_at", { ascending: false })) ?? [];
  for (const section of sections) {
    const found = Object.entries(section.contacts.students).find(([, s]) => s.email === user.email && isComplete(s));
    if (!found) continue;
    const [key, contact] = found;
    const { error } = await service.from("profiles").update({ usn: contact.usn, section_id: section.id }).eq("id", user.id);
    if (error?.code === "23505") throw new UserError(`USN ${contact.usn} is already linked to another account. Ask the admin.`);
    unwrap({ data: null, error });
    return { section, key, contact };
  }
  return null;
}

/** Reads the student's attendance now and submits what it says. Returns the request id. */
export async function applyForNoc(user: User): Promise<string> {
  const link = await linkStudent(user);
  if (!link) throw new UserError(`${user.email} is not in any section yet. Ask your class teacher to have the admin add it.`);
  const { section, key, contact } = link;

  const statement = await readStatement(section);
  const student = statement.students.find((s) => nameKey(s.name) === key);
  if (!student) throw new UserError("Your name is not in the latest attendance sheet. Tell your class teacher.");
  if (student.attendance === null) throw new UserError("Your Final Attendance is empty in the attendance sheet. Tell your class teacher.");
  const missing = facultyMissing(statement, section.contacts);
  if (missing.length > 0) {
    throw new UserError("Your section is not ready yet. Ask the admin to add the email of:", missing);
  }

  return unwrap(
    await createServiceClient().rpc("submit_application", {
      p_student: user.id,
      p_name: student.name,
      p_attendance: student.attendance,
      p_class_teacher: section.contacts.faculty[nameKey(CLASS_TEACHER)],
      p_mentor: contact.mentorEmail,
      p_subjects: subjectsWithEmails(statement, section.contacts),
    }),
  );
}
