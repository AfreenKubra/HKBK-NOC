import "server-only";
import { unwrap, UserError } from "./action";
import type { User } from "./auth";
import { readSection, SheetError } from "./sheets/client";
import { issuesFor, parseSection, subjectsFor, type ParseResult } from "./sheets/parse";
import { createServiceClient } from "./supabase/service";

export interface Section {
  id: string;
  department: string;
  semester: number;
  name: string;
  sheet_id: string;
  sheet_tab: string;
  contacts_sheet_id: string;
  has_electives: boolean;
}

// Sign-ins look through every section, so a class arriving together would use up
// Google's per-minute allowance. A minute-old roster is fine for finding a USN;
// applying always reads the sheet fresh.
const ROSTER_TTL_MS = 60_000;
const rosters = new Map<string, { at: number; result: Promise<ParseResult> }>();

function recentRoster(section: Section): Promise<ParseResult> {
  const cached = rosters.get(section.id);
  if (cached && Date.now() - cached.at < ROSTER_TTL_MS) return cached.result;
  const result = readSection(section).then(parseSection);
  rosters.set(section.id, { at: Date.now(), result });
  result.catch(() => rosters.delete(section.id));
  return result;
}

/** Finds the student's email in the section sheets and stores their USN and section. */
export async function linkStudent(user: Pick<User, "id" | "email">): Promise<Section | null> {
  const service = createServiceClient();
  const sections: Section[] = unwrap(await service.from("sections").select().order("created_at", { ascending: false })) ?? [];
  const results = await Promise.allSettled(sections.map(recentRoster));
  for (const [i, result] of results.entries()) {
    if (result.status === "rejected") continue;
    const student = result.value.sheet.students.find((s) => s.email === user.email);
    if (!student) continue;
    const { error } = await service
      .from("profiles")
      .update({ usn: student.usn, section_id: sections[i].id, full_name: student.name })
      .eq("id", user.id);
    if (error?.code === "23505") throw new UserError(`USN ${student.usn} is already linked to another account. Ask the admin.`);
    unwrap({ data: null, error });
    return sections[i];
  }
  const failure = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
  // "Not found" would be misleading when some sheets could not be read at all.
  if (failure) throw failure.reason instanceof SheetError ? failure.reason : new Error("Reading a section sheet failed", { cause: failure.reason });
  return null;
}

/** Reads the student's section sheet now and submits what it says. Returns the request id. */
export async function applyForNoc(user: User): Promise<string> {
  const service = createServiceClient();
  const own = user.sectionId
    ? (unwrap(await service.from("sections").select().eq("id", user.sectionId).maybeSingle()) as Section | null)
    : null;

  let section = own;
  let result = section && parseSection(await readSection(section));
  let student = result?.sheet.students.find((s) => s.email === user.email);
  if (!student) {
    // New semester, new sheet: look for the student again before giving up.
    section = await linkStudent(user);
    result = section && parseSection(await readSection(section));
    student = result?.sheet.students.find((s) => s.email === user.email);
  }
  if (!section || !result || !student) {
    throw new UserError(`${user.email} is not in any section sheet. Ask your class teacher to add it.`);
  }

  const issues = issuesFor(result, student.usn);
  if (issues.length > 0) {
    throw new UserError("Your section sheet has a problem. Send this to your class teacher:", issues);
  }
  if (student.usn !== user.usn) {
    unwrap(await service.from("profiles").update({ usn: student.usn }).eq("id", user.id));
  }

  return unwrap(
    await service.rpc("submit_application", {
      p_student: user.id,
      p_name: student.name,
      p_attendance: student.attendance,
      p_class_teacher: result.sheet.classTeacherEmail,
      p_mentor: student.mentorEmail,
      p_subjects: subjectsFor(result.sheet, student.usn),
    }),
  );
}
