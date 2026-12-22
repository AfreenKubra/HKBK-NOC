export type Cell = string | number | boolean | null | undefined;
export type Rows = Cell[][];

export interface Statement {
  students: { name: string; attendance: number | null }[];
  subjects: { code: string; name: string; faculty: string }[];
}

const text = (cell: Cell) => String(cell ?? "").trim();
const headerKey = (cell: Cell) => text(cell).toLowerCase().replace(/\s+/g, " ");
/** Names are retyped in every new attendance sheet, so case, dots and spacing do not count. */
export const nameKey = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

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

/**
 * Reads the department's statement of attendance. It is made for printing: titles on
 * top, a three-row heading, the students, then a table of subjects in two halves side
 * by side. Everything is found by its heading, because the number of subjects, and so
 * every column after them, differs between sections.
 */
export function parseStatement(rows: Rows): { statement: Statement; issues: string[] } {
  const statement: Statement = { students: [], subjects: [] };
  const issues: string[] = [];
  const report = (message: string) => issues.push(`Attendance sheet${message}`);

  const top = rows.findIndex((row) => row.some((cell) => headerKey(cell) === "final attendance"));
  const heading = (rows[top] ?? []).map(headerKey);
  const [numberAt, nameAt, finalAt] = ["#", "student name", "final attendance"].map((name) => heading.indexOf(name));
  if (numberAt === -1 || nameAt === -1 || finalAt === -1) {
    report(': the headings "#", "STUDENT NAME" and "Final Attendance" must be in one row.');
    return { statement, issues };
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
    return { statement, issues };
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
  for (const key of findDuplicates(statement.students.map((s) => nameKey(s.name)))) {
    report(`: two students are named "${key}". Add an initial to tell them apart.`);
  }
  return { statement, issues };
}
