import { facultyMissing, isComplete, type Contacts } from "@/lib/contacts";
import { nameKey, type Statement } from "@/lib/sheets/parse";

/** One sentence on what a section still needs before its students can apply. */
export function progress(statement: Statement, contacts: Contacts): string {
  const faculty = facultyMissing(statement, contacts);
  if (faculty.length > 0) return `Nobody can apply until these have an email: ${faculty.join(", ")}.`;
  const ready = statement.students.filter((s) => isComplete(contacts.students[nameKey(s.name)])).length;
  return `${ready} of ${statement.students.length} students can apply.`;
}
