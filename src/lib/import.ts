import { isCollegeEmail, isUsn, normalizeEmail, normalizeUsn } from "./usn";

export interface StudentRow {
  usn: string;
  name: string;
  email: string;
  semester: number;
  section: string;
  mentor_email: string;
}
export interface StaffRow {
  name: string;
  email: string;
}
export interface SubjectRow {
  code: string;
  name: string;
  elective: boolean;
}
export interface Parsed<Row> {
  rows: Row[];
  problems: string[];
}

/** Splits rows copied from a spreadsheet (tabs) or a CSV file (commas), leaving out a heading row. */
function cells(pasted: string, heading: string): { line: number; values: string[] }[] {
  return pasted
    .split(/\r?\n/)
    .map((text, i) => ({ line: i + 1, values: text.split(text.includes("\t") ? "\t" : ",").map((cell) => cell.trim()) }))
    .filter(({ values }) => values.some(Boolean) && values[0].toLowerCase() !== heading);
}

function repeated(values: string[], what: string): string[] {
  const twice = new Set(values.filter((value, i) => values.indexOf(value) !== i));
  return [...twice].map((value) => `${what} ${value} is listed twice.`);
}

/** Columns: USN, name, email, semester, section, and optionally the mentor's email. */
export function parseStudents(pasted: string): Parsed<StudentRow> {
  const problems: string[] = [];
  const rows = cells(pasted, "usn").map(({ line, values }) => {
    const [usn = "", name = "", email = "", semester = "", section = "", mentor = ""] = values;
    const row = {
      usn: normalizeUsn(usn),
      name,
      email: normalizeEmail(email),
      semester: Number(semester),
      section: section.toUpperCase(),
      mentor_email: normalizeEmail(mentor),
    };
    const wrong = [
      !isUsn(row.usn) && `"${usn}" is not a valid USN`,
      !name && "the name is missing",
      !isCollegeEmail(row.email) && `"${email}" is not an @hkbk.edu.in email`,
      !isSemester(row.semester) && `"${semester}" is not a semester from 1 to 8`,
      !/^[A-Z0-9]{1,5}$/.test(row.section) && `"${section}" is not a section such as A`,
      row.mentor_email && !isCollegeEmail(row.mentor_email) && `the mentor "${mentor}" is not an @hkbk.edu.in email`,
    ].filter(Boolean);
    if (wrong.length > 0) problems.push(`Row ${line}: ${wrong.join(", ")}.`);
    return row;
  });
  problems.push(...repeated(rows.map((r) => r.usn), "USN"), ...repeated(rows.map((r) => r.email), "Email"));
  return { rows, problems };
}

/** Columns: name, email. */
export function parseStaff(pasted: string): Parsed<StaffRow> {
  const problems: string[] = [];
  const rows = cells(pasted, "name").map(({ line, values: [name = "", email = ""] }) => {
    const row = { name, email: normalizeEmail(email) };
    if (!name) problems.push(`Row ${line}: the name is missing.`);
    if (!isCollegeEmail(row.email)) problems.push(`Row ${line}: "${email}" is not an @hkbk.edu.in email.`);
    return row;
  });
  problems.push(...repeated(rows.map((r) => r.email), "Email"));
  return { rows, problems };
}

/** Columns: code, name, and optionally the word "elective". */
export function parseSubjects(pasted: string): Parsed<SubjectRow> {
  const problems: string[] = [];
  const parsed = cells(pasted, "code").map(({ line, values: [code = "", name = "", kind = ""] }) => {
    if (!code || !name) problems.push(`Row ${line}: write the code, then the name.`);
    if (kind && kind.toLowerCase() !== "elective") problems.push(`Row ${line}: the third column can only be "elective" or empty.`);
    return { code: code.replace(/\s+/g, "").toUpperCase(), name, elective: Boolean(kind) };
  });
  // The college prints a lab under its theory paper's code. They are cleared separately.
  const rows = parsed.map((row, i) => {
    const shared = parsed.some((other, j) => j !== i && other.code === row.code);
    return shared && /\blab/i.test(row.name) ? { ...row, code: `${row.code}-LAB` } : row;
  });
  problems.push(...repeated(rows.map((r) => r.code).filter(Boolean), "Code"));
  return { rows, problems };
}

export function isSemester(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= 8;
}

/** The "Add missing details" form. Rows left empty are skipped, half-filled ones are not. */
export function readDetails(form: FormData) {
  const column = (name: string) => form.getAll(name).map((value) => String(value).trim());
  const problems: string[] = [];
  const emails = column("faculty_email").map(normalizeEmail);
  const faculty = column("faculty").map((name, i) => ({ name, email: emails[i] })).filter((row) => row.email);
  for (const { name, email } of faculty) {
    if (!isCollegeEmail(email)) problems.push(`${name}: "${email}" is not an @hkbk.edu.in email.`);
  }
  const [names, usns, studentEmails] = ["student", "usn", "email"].map(column);
  const filled = column("key")
    .map((key, i) => ({ key, name: names[i], usn: normalizeUsn(usns[i]), email: normalizeEmail(studentEmails[i]) }))
    .filter((row) => row.usn || row.email);
  for (const { name, usn, email } of filled) {
    if (!isUsn(usn)) problems.push(usn ? `${name}: "${usn}" is not a valid USN.` : `${name}: add the USN too.`);
    if (!isCollegeEmail(email)) problems.push(email ? `${name}: "${email}" is not an @hkbk.edu.in email.` : `${name}: add the email too.`);
  }
  problems.push(...repeated(filled.map((r) => r.usn).filter(Boolean), "USN"), ...repeated(filled.map((r) => r.email).filter(Boolean), "Email"));
  return { faculty, students: filled.map(({ key, usn, email }) => ({ key, usn, email })), problems };
}
