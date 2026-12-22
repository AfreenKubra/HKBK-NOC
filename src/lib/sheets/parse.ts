import { isCollegeEmail, isUsn, normalizeEmail, normalizeUsn } from "../usn";

export type Cell = string | number | boolean | null | undefined;
export type Rows = Cell[][];

export interface SheetTabs {
  /** The department's own statement of attendance, laid out for printing. */
  attendance: Rows;
  /** The next three come from the contacts sheet. */
  students: Rows;
  faculty: Rows;
  /** Null when the section has no Electives tab. */
  electives: Rows | null;
}

export interface Student {
  usn: string;
  name: string;
  email: string;
  attendance: number;
  mentorEmail: string;
}

export interface Subject {
  code: string;
  name: string;
  faculty_name: string;
  faculty_email: string;
}

export interface SectionSheet {
  students: Student[];
  subjects: Subject[];
  classTeacherEmail: string;
  /** Subject code to the USNs taking it. Subjects that are not keys here are core. */
  electives: Map<string, Set<string>>;
}

export interface SheetIssue {
  message: string;
  /** Set when the problem affects only this student, so the rest of the class can still apply. */
  usn?: string;
}

export interface ParseResult {
  sheet: SectionSheet;
  issues: SheetIssue[];
  /** Students in the attendance sheet who are not in the contacts sheet, so cannot apply yet. */
  withoutContact: string[];
}

const COLUMNS = {
  Students: ["Name", "USN", "Email", "Mentor email"],
  Faculty: ["Name", "Email"],
  Electives: ["USN", "Subject code"],
} as const;

const text = (cell: Cell) => String(cell ?? "").trim();
const headerKey = (cell: Cell) => text(cell).toLowerCase().replace(/\s+/g, " ");
/** Names are typed by hand in two sheets, so case, dots and spacing do not count. */
const nameKey = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const CLASS_TEACHER = "Class teacher";

/** Maps each required column to its cells, row by row. Column order does not matter. */
function readTab<T extends keyof typeof COLUMNS>(tab: T, rows: Rows, issues: SheetIssue[]) {
  type Column = (typeof COLUMNS)[T][number];
  const header = (rows[0] ?? []).map(headerKey);
  const index = new Map<string, number>();
  for (const column of COLUMNS[tab]) {
    const at = header.indexOf(headerKey(column));
    if (at === -1) issues.push({ message: `Contacts, ${tab} tab: column "${column}" is missing from the first row.` });
    index.set(column, at);
  }
  if ([...index.values()].includes(-1)) return [];
  return rows
    .slice(1)
    .map((row, i) => ({ line: i + 2, get: (column: Column): Cell => row[index.get(column)!] }))
    .filter(({ get }) => COLUMNS[tab].some((column) => text(get(column as Column)) !== ""));
}

/**
 * Reads the attendance column. Google returns a cell formatted as a percentage as a
 * fraction (0.825 for 82.5%), so a column where nothing exceeds 1 is taken as fractions.
 * Values are cut, never rounded, to two decimals: 74.996 must not become 75.
 */
export function parseAttendance(cells: Cell[]): (number | null)[] {
  const values = cells.map((cell) => {
    if (typeof cell === "number") return cell;
    const cleaned = text(cell).replace(/\s*%$/, "");
    return /^\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : null;
  });
  const typedAsPercent = cells.some((cell) => typeof cell === "string" && cell.trim().endsWith("%"));
  const numbers = values.filter((v): v is number => v !== null);
  const fractions = !typedAsPercent && numbers.some((v) => v > 0) && numbers.every((v) => v <= 1);
  return values.map((value) => {
    if (value === null) return null;
    // Between 0 and 1 in a column of whole percentages is one stray percent-formatted cell.
    if (!fractions && value > 0 && value < 1) return null;
    const percent = fractions ? value * 100 : value;
    if (percent < 0) return null;
    // Medical, sports and event credit is added on top, which can pass 100.
    return Math.min(100, Math.floor(percent * 100 + 1e-6) / 100);
  });
}

function findDuplicates(values: string[]): string[] {
  return [...new Set(values.filter((value, i) => values.indexOf(value) !== i))];
}

interface Statement {
  students: { name: string; attendance: number | null }[];
  subjects: { code: string; name: string; faculty: string }[];
}

/**
 * Reads the department's statement of attendance. It is made for printing: titles on
 * top, a three-row heading, the students, then a table of subjects in two halves side
 * by side. Everything is found by its heading, because the number of subjects, and so
 * every column after them, differs between sections.
 */
export function parseStatement(rows: Rows, issues: SheetIssue[]): Statement {
  const statement: Statement = { students: [], subjects: [] };
  const report = (message: string) => issues.push({ message: `Attendance sheet${message}` });

  const top = rows.findIndex((row) => row.some((cell) => headerKey(cell) === "final attendance"));
  const heading = (rows[top] ?? []).map(headerKey);
  const [numberAt, nameAt, finalAt] = ["#", "student name", "final attendance"].map((name) => heading.indexOf(name));
  if (numberAt === -1 || nameAt === -1 || finalAt === -1) {
    report(': the headings "#", "STUDENT NAME" and "Final Attendance" must be in one row.');
    return statement;
  }

  const isSubjectName = (cell: Cell) => ["sub name", "subject name"].includes(headerKey(cell));
  const tableTop = rows.findIndex((row, i) => i > top && row.some(isSubjectName));
  const studentRows = rows
    .slice(top + 1, tableTop === -1 ? undefined : tableTop)
    // Only student rows are numbered.
    .filter((row) => /^\d+$/.test(text(row[numberAt])) && text(row[nameAt]));
  const attendance = parseAttendance(studentRows.map((row) => row[finalAt]));
  statement.students = studentRows.map((row, i) => ({
    name: text(row[nameAt]).replace(/\s+/g, " "),
    attendance: attendance[i],
  }));

  if (tableTop === -1) {
    report(': the subject table below the students, starting with "Sub Name", was not found.');
    return statement;
  }
  const tableHeading = rows[tableTop];
  const halves = tableHeading.flatMap((cell, at) => (isSubjectName(cell) ? [at] : []));
  halves.forEach((nameColumn, half) => {
    const end = halves[half + 1] ?? Infinity;
    const codeColumn = tableHeading.findIndex((cell, at) => at > nameColumn && at < end && headerKey(cell) === "subject code");
    if (codeColumn === -1) return report(`, row ${tableTop + 1}: "Subject Code" is missing beside "${text(tableHeading[nameColumn])}".`);
    for (let i = tableTop + 1; i < rows.length; i++) {
      const name = text(rows[i][nameColumn]);
      const code = text(rows[i][codeColumn]).replace(/\s+/g, "").toUpperCase();
      // The signatures come after the first empty row.
      if (!name && !code) break;
      if (!name || !code) {
        report(`, row ${i + 1}: "${name || code}" needs both a subject name and a code.`);
        continue;
      }
      // The heading over the right half's faculty is often left empty, so take the next filled cell.
      const faculty = rows[i].slice(codeColumn + 1, end).map(text).find(Boolean) ?? "";
      statement.subjects.push({ code, name, faculty });
    }
  });

  // A lab can share its theory paper's code, but is approved separately.
  const shared = findDuplicates(statement.subjects.map((s) => s.code));
  for (const subject of statement.subjects) {
    if (shared.includes(subject.code) && /\blab\b/i.test(subject.name)) subject.code += "-LAB";
  }

  const columns = heading.slice(nameAt + 1, finalAt).filter((cell) => /\d/.test(cell)).length;
  if (columns !== statement.subjects.length) {
    report(` has ${columns} subject columns but ${statement.subjects.length} subjects in the table below them. Add the missing ones.`);
  }
  for (const code of findDuplicates(statement.subjects.map((s) => s.code))) report(`: subject code ${code} is listed twice.`);
  return statement;
}

/** Checks a whole section and reports every problem at once, with sheet row numbers. */
export function parseSection(tabs: SheetTabs): ParseResult {
  const issues: SheetIssue[] = [];
  const report = (message: string, usn?: string) => issues.push({ message, usn });

  const statement = parseStatement(tabs.attendance, issues);
  const names = statement.students.map((s) => nameKey(s.name));
  const repeated = new Set(findDuplicates(names));
  const attendance = new Map(statement.students.map((s, i) => [names[i], s.attendance]));

  const studentRows = readTab("Students", tabs.students, issues);
  const students = studentRows.map(({ line, get }): Student => {
    const student = {
      usn: normalizeUsn(text(get("USN"))),
      name: text(get("Name")).replace(/\s+/g, " "),
      email: normalizeEmail(text(get("Email"))),
      attendance: 0,
      mentorEmail: normalizeEmail(text(get("Mentor email"))),
    };
    const fail = (problem: string) => report(`Contacts, Students tab, row ${line}: ${problem}`, student.usn);
    if (!isUsn(student.usn)) fail(`"${student.usn}" is not a valid USN.`);
    if (!isCollegeEmail(student.email)) fail("Email must end in @hkbk.edu.in.");
    if (!isCollegeEmail(student.mentorEmail)) fail("Mentor email must end in @hkbk.edu.in.");

    const key = nameKey(student.name);
    const found = attendance.get(key);
    if (!key) fail("Name is empty.");
    else if (repeated.has(key)) fail(`"${student.name}" is in the attendance sheet more than once. Make the names different in both sheets.`);
    else if (found === undefined) fail(`"${student.name}" is not in the attendance sheet. Spell the name the same way in both.`);
    else if (found === null) fail(`"${student.name}" has no usable Final Attendance.`);
    else student.attendance = found;
    return student;
  });

  const faculty = new Map<string, string>();
  for (const { line, get } of readTab("Faculty", tabs.faculty, issues)) {
    const email = normalizeEmail(text(get("Email")));
    if (!isCollegeEmail(email)) report(`Contacts, Faculty tab, row ${line}: Email must end in @hkbk.edu.in.`);
    const key = nameKey(text(get("Name")));
    if (faculty.has(key) && faculty.get(key) !== email) {
      report(`Contacts, Faculty tab, row ${line}: "${text(get("Name"))}" is listed with two different emails.`);
    }
    faculty.set(key, email);
  }
  const subjects = statement.subjects.map(({ code, name, faculty: person }): Subject => {
    // A subject whose faculty the attendance sheet leaves empty can be listed by its own name.
    const email = faculty.get(nameKey(person || name));
    if (email === undefined) {
      report(
        person
          ? `Contacts, Faculty tab: "${person}" (${name}) is missing.`
          : `The attendance sheet names no faculty for "${name}". Add them there, or add a row named "${name}" to the Faculty tab.`,
      );
    }
    return { code, name, faculty_name: person, faculty_email: email ?? "" };
  });
  const classTeacherEmail = faculty.get(nameKey(CLASS_TEACHER)) ?? "";

  const electives = new Map<string, Set<string>>();
  if (tabs.electives) {
    const usns = new Set(students.map((s) => s.usn));
    const codes = new Set(subjects.map((s) => s.code));
    for (const { line, get } of readTab("Electives", tabs.electives, issues)) {
      const usn = normalizeUsn(text(get("USN")));
      const code = text(get("Subject code")).toUpperCase();
      if (!usns.has(usn)) report(`Contacts, Electives tab, row ${line}: USN "${usn}" is not in the Students tab.`, usn);
      if (!codes.has(code)) report(`Contacts, Electives tab, row ${line}: subject "${code}" is not in the attendance sheet.`, usn);
      electives.set(code, (electives.get(code) ?? new Set()).add(usn));
    }
  }

  // A missing column is already reported; these would only repeat it.
  const columnsFound = !issues.some((issue) => issue.message.includes("is missing from the first row"));
  if (columnsFound) {
    if (students.length === 0) report("Contacts, Students tab has no students.");
    if (!classTeacherEmail) report(`Contacts, Faculty tab: add a row named "${CLASS_TEACHER}" with their email.`);
  }
  for (const usn of findDuplicates(students.map((s) => s.usn))) report(`Contacts, Students tab: USN ${usn} appears more than once.`, usn);
  for (const email of findDuplicates(students.map((s) => s.email).filter(Boolean))) {
    for (const { usn } of students.filter((s) => s.email === email)) {
      report(`Contacts, Students tab: ${usn} shares the email ${email} with another student.`, usn);
    }
  }
  const sheet = { students, subjects, classTeacherEmail, electives };
  // Being named as an approver leads to a staff role, which a student must never get.
  const approvers = new Set(approverEmails(sheet));
  for (const student of students) {
    if (student.email && approvers.has(student.email)) {
      report(`${student.email} is listed both as a student and as an approver.`, student.usn);
    }
  }
  const listed = new Set(students.map((s) => nameKey(s.name)));
  return { sheet, issues, withoutContact: statement.students.filter((_, i) => !listed.has(names[i])).map((s) => s.name) };
}

/** The problems that stop this one student from applying. */
export function issuesFor(result: ParseResult, usn: string): string[] {
  return result.issues.filter((issue) => !issue.usn || issue.usn === usn).map((issue) => issue.message);
}

/** The subjects whose teachers must approve this student. */
export function subjectsFor(sheet: SectionSheet, usn: string): Subject[] {
  return sheet.subjects.filter((subject) => {
    const takers = sheet.electives.get(subject.code);
    return !takers || takers.has(usn);
  });
}

export function approverEmails(sheet: SectionSheet): string[] {
  return [
    ...new Set([
      sheet.classTeacherEmail,
      ...sheet.subjects.map((s) => s.faculty_email),
      ...sheet.students.map((s) => s.mentorEmail),
    ]),
  ];
}
