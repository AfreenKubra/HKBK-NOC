import { isCollegeEmail, isUsn, normalizeEmail, normalizeUsn } from "../usn";

export type Cell = string | number | boolean | null | undefined;
export type Rows = Cell[][];

export interface SheetTabs {
  students: Rows;
  subjects: Rows;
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
}

const COLUMNS = {
  Students: ["USN", "Name", "Email", "Overall %", "Mentor email"],
  Subjects: ["Subject code", "Subject name", "Faculty name", "Faculty email", "Class teacher email"],
  Electives: ["USN", "Subject code"],
} as const;

const text = (cell: Cell) => String(cell ?? "").trim();
const headerKey = (cell: Cell) => text(cell).toLowerCase().replace(/\s+/g, " ");

/** Maps each required column to its cells, row by row. Column order does not matter. */
function readTab<T extends keyof typeof COLUMNS>(tab: T, rows: Rows, issues: SheetIssue[]) {
  type Column = (typeof COLUMNS)[T][number];
  const header = (rows[0] ?? []).map(headerKey);
  const index = new Map<string, number>();
  for (const column of COLUMNS[tab]) {
    const at = header.indexOf(headerKey(column));
    if (at === -1) issues.push({ message: `${tab} tab: column "${column}" is missing from the first row.` });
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
    if (percent < 0 || percent > 100) return null;
    return Math.floor(percent * 100 + 1e-6) / 100;
  });
}

function findDuplicates(values: string[]): string[] {
  return [...new Set(values.filter((value, i) => values.indexOf(value) !== i))];
}

/** Checks a whole section and reports every problem at once, with sheet row numbers. */
export function parseSection(tabs: SheetTabs): ParseResult {
  const issues: SheetIssue[] = [];
  const report = (message: string, usn?: string) => issues.push({ message, usn });

  const studentRows = readTab("Students", tabs.students, issues);
  const attendance = parseAttendance(studentRows.map(({ get }) => get("Overall %")));
  const students = studentRows.map(({ line, get }, i): Student => {
    const student = {
      usn: normalizeUsn(text(get("USN"))),
      name: text(get("Name")),
      email: normalizeEmail(text(get("Email"))),
      attendance: attendance[i] ?? 0,
      mentorEmail: normalizeEmail(text(get("Mentor email"))),
    };
    const fail = (problem: string) => report(`Students tab, row ${line}: ${problem}`, student.usn);
    if (!isUsn(student.usn)) fail(`"${student.usn}" is not a valid USN.`);
    if (!student.name) fail("Name is empty.");
    if (!isCollegeEmail(student.email)) fail("Email must end in @hkbk.edu.in.");
    if (attendance[i] === null) {
      fail(`Overall % "${text(get("Overall %"))}" is not a percentage from 0 to 100, or is formatted differently from the rest of the column.`);
    }
    if (!isCollegeEmail(student.mentorEmail)) fail("Mentor email must end in @hkbk.edu.in.");
    return student;
  });

  const classTeachers = new Set<string>();
  const subjects = readTab("Subjects", tabs.subjects, issues).map(({ line, get }): Subject => {
    const subject = {
      code: text(get("Subject code")).toUpperCase(),
      name: text(get("Subject name")),
      faculty_name: text(get("Faculty name")),
      faculty_email: normalizeEmail(text(get("Faculty email"))),
    };
    const where = `Subjects tab, row ${line}`;
    if (!subject.code) report(`${where}: Subject code is empty.`);
    if (!subject.name) report(`${where}: Subject name is empty.`);
    if (!isCollegeEmail(subject.faculty_email)) report(`${where}: Faculty email must end in @hkbk.edu.in.`);
    // Filling the class teacher in once is enough; the other rows may be blank.
    const classTeacher = normalizeEmail(text(get("Class teacher email")));
    if (classTeacher) {
      classTeachers.add(classTeacher);
      if (!isCollegeEmail(classTeacher)) report(`${where}: Class teacher email must end in @hkbk.edu.in.`);
    }
    return subject;
  });

  const electives = new Map<string, Set<string>>();
  if (tabs.electives) {
    const usns = new Set(students.map((s) => s.usn));
    const codes = new Set(subjects.map((s) => s.code));
    for (const { line, get } of readTab("Electives", tabs.electives, issues)) {
      const usn = normalizeUsn(text(get("USN")));
      const code = text(get("Subject code")).toUpperCase();
      if (!usns.has(usn)) report(`Electives tab, row ${line}: USN "${usn}" is not in the Students tab.`, usn);
      if (!codes.has(code)) report(`Electives tab, row ${line}: subject "${code}" is not in the Subjects tab.`, usn);
      electives.set(code, (electives.get(code) ?? new Set()).add(usn));
    }
  }

  // A missing column is already reported; these would only repeat it.
  const columnsFound = !issues.some((issue) => issue.message.includes("is missing from the first row"));
  if (columnsFound) {
    if (students.length === 0) report("Students tab has no students.");
    if (subjects.length === 0) report("Subjects tab has no subjects.");
    else if (classTeachers.size === 0) report("Subjects tab: Class teacher email is empty.");
  }
  if (classTeachers.size > 1) {
    report(`Subjects tab: Class teacher email must be the same on every row, found ${[...classTeachers].join(", ")}.`);
  }
  for (const usn of findDuplicates(students.map((s) => s.usn))) report(`Students tab: USN ${usn} appears more than once.`, usn);
  for (const email of findDuplicates(students.map((s) => s.email).filter(Boolean))) {
    for (const { usn } of students.filter((s) => s.email === email)) {
      report(`Students tab: ${usn} shares the email ${email} with another student.`, usn);
    }
  }
  for (const pair of findDuplicates(subjects.map((s) => `${s.code} with ${s.faculty_email}`))) {
    report(`Subjects tab: ${pair} appears more than once.`);
  }

  const sheet = { students, subjects, classTeacherEmail: [...classTeachers][0] ?? "", electives };
  // Being named as an approver leads to a staff role, which a student must never get.
  const approvers = new Set(approverEmails(sheet));
  for (const student of students) {
    if (student.email && approvers.has(student.email)) {
      report(`${student.email} is listed both as a student and as an approver.`, student.usn);
    }
  }
  return { sheet, issues };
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
