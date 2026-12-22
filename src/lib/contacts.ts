import { nameKey, type Statement } from "./sheets/parse";
import { isCollegeEmail, isUsn, normalizeEmail, normalizeUsn } from "./usn";

/** What the attendance sheet does not hold, typed in by an admin. Keyed by nameKey(). */
export interface Contacts {
  faculty: Record<string, string>;
  students: Record<string, StudentContact>;
}
export interface StudentContact {
  usn: string;
  email: string;
  mentorEmail: string;
}
export interface Subject {
  code: string;
  name: string;
  faculty_name: string;
  faculty_email: string;
}

export const CLASS_TEACHER = "Class teacher";

/**
 * Everyone who needs an email: the class teacher, then each faculty member once. A
 * subject for which the sheet names nobody is listed by its own name.
 */
export function facultyToContact(statement: Statement): { key: string; label: string; subjects: string[] }[] {
  const people = new Map([[nameKey(CLASS_TEACHER), { label: CLASS_TEACHER, subjects: [] as string[] }]]);
  for (const { name, faculty } of statement.subjects) {
    const label = faculty || name;
    const person = people.get(nameKey(label)) ?? { label, subjects: [] };
    person.subjects.push(name);
    people.set(nameKey(label), person);
  }
  return [...people].map(([key, person]) => ({ key, ...person }));
}

export function subjectsWithEmails(statement: Statement, contacts: Contacts): Subject[] {
  return statement.subjects.map(({ code, name, faculty }) => ({
    code,
    name,
    faculty_name: faculty,
    faculty_email: contacts.faculty[nameKey(faculty || name)] ?? "",
  }));
}

/** The people whose email is still missing. Nobody in the section can apply until there are none. */
export function facultyMissing(statement: Statement, contacts: Contacts): string[] {
  return facultyToContact(statement).filter(({ key }) => !contacts.faculty[key]).map(({ label }) => label);
}

export function isComplete(student: StudentContact | undefined): student is StudentContact {
  return Boolean(student?.usn && student.email && student.mentorEmail);
}

export function approverEmails(contacts: Contacts): string[] {
  const mentors = Object.values(contacts.students).map((s) => s.mentorEmail);
  return [...new Set([...Object.values(contacts.faculty), ...mentors])].filter(Boolean);
}

/** Tidies what was typed. An empty box is fine, because a section can be filled in over several days. */
export function cleanContacts(contacts: Contacts, label: (key: string) => string): { contacts: Contacts; problems: string[] } {
  const problems: string[] = [];
  const email = (value: string, whose: string) => {
    const cleaned = normalizeEmail(value);
    if (cleaned && !isCollegeEmail(cleaned)) problems.push(`${whose}: "${cleaned}" does not end in @hkbk.edu.in.`);
    return cleaned;
  };
  const faculty = Object.fromEntries(Object.entries(contacts.faculty).map(([key, value]) => [key, email(value, label(key))]));

  const seen = new Map<string, string>();
  const students = Object.fromEntries(
    Object.entries(contacts.students).map(([key, row]) => {
      const student = {
        usn: normalizeUsn(row.usn),
        email: email(row.email, label(key)),
        mentorEmail: email(row.mentorEmail, `${label(key)}, mentor`),
      };
      if (student.usn && !isUsn(student.usn)) problems.push(`${label(key)}: "${student.usn}" is not a valid USN.`);
      for (const value of [student.usn, student.email].filter(Boolean)) {
        const other = seen.get(value);
        if (other) problems.push(`${label(key)}: ${value} is also given for ${other}.`);
        seen.set(value, label(key));
      }
      return [key, student];
    }),
  );
  return { contacts: { faculty, students }, problems };
}

/**
 * Reads rows copied from a spreadsheet: name, USN, email and mentor email, in that
 * order. A cell left empty keeps what the app already has.
 */
export function pasteStudents(
  pasted: string,
  current: Contacts["students"],
  known: Set<string>,
): { students: Contacts["students"]; count: number; unknown: string[] } {
  const students = { ...current };
  const unknown: string[] = [];
  let count = 0;
  for (const line of pasted.split(/\r?\n/)) {
    const [name = "", usn = "", email = "", mentorEmail = ""] = line.split("\t").map((cell) => cell.trim());
    const key = nameKey(name);
    if (!key || (key === "name" && nameKey(usn) === "usn")) continue;
    if (!known.has(key)) {
      unknown.push(name);
      continue;
    }
    const old = students[key];
    students[key] = {
      usn: usn || (old?.usn ?? ""),
      email: email || (old?.email ?? ""),
      mentorEmail: mentorEmail || (old?.mentorEmail ?? ""),
    };
    count += 1;
  }
  return { students, count, unknown };
}
