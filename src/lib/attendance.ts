export interface AttendanceRow {
  usn: string;
  held: number | null;
  attended: number | null;
  enrolled: boolean;
  hold_reason: string | null;
}
export interface CreditRow {
  usn: string;
  medical: number;
  sports: number;
  events: number;
}

/** Whole numbers only. Empty is null, anything else is NaN. */
const count = (value: string) => (value === "" ? null : /^\d{1,3}$/.test(value) ? Number(value) : NaN);

/**
 * Reads the attendance form: one set of fields per student, in the order of the "usn"
 * fields. An empty Held takes the number typed at the top for the whole class.
 */
export function readAttendance(form: FormData): { rows: AttendanceRow[]; problems: string[] } {
  const column = (name: string) => form.getAll(name).map((value) => String(value).trim());
  const [names, held, attended, holds] = ["name", "held", "attended", "hold"].map(column);
  const classHeld = String(form.get("class_held") ?? "").trim();
  const skips = new Set(column("not_taking"));
  const problems: string[] = [];
  const rows = column("usn").map((usn, i) => {
    if (skips.has(usn)) return { usn, held: null, attended: null, enrolled: false, hold_reason: null };
    const row = {
      usn,
      attended: count(attended[i]),
      held: attended[i] === "" && held[i] === "" ? null : count(held[i] || classHeld),
      enrolled: true,
      hold_reason: holds[i].slice(0, 500) || null,
    };
    if (Number.isNaN(row.attended) || Number.isNaN(row.held)) problems.push(`${names[i]}: use whole numbers.`);
    else if (row.attended === null && row.held !== null) problems.push(`${names[i]}: fill in how many classes they attended.`);
    else if (row.attended !== null && row.held === null) problems.push(`${names[i]}: fill in how many classes were held.`);
    else if (row.held !== null && (row.held < 1 || row.held > 500)) problems.push(`${names[i]}: classes held must be from 1 to 500.`);
    else if (row.attended! > row.held!) problems.push(`${names[i]}: attended ${row.attended} of only ${row.held} classes.`);
    return row;
  });
  return { rows, problems };
}

/** Reads the class teacher's credit form. Empty means none. */
export function readCredits(form: FormData): { rows: CreditRow[]; problems: string[] } {
  const problems: string[] = [];
  const names = form.getAll("name").map(String);
  const column = (field: string) =>
    form.getAll(field).map((value, i) => {
      const credit = Number(String(value).trim() || 0);
      if (!(credit >= 0 && credit <= 100)) problems.push(`${names[i]}: ${field} must be from 0 to 100.`);
      return credit;
    });
  const [medical, sports, events] = ["medical", "sports", "events"].map(column);
  const rows = form.getAll("usn").map((usn, i) => ({ usn: String(usn), medical: medical[i], sports: sports[i], events: events[i] }));
  return { rows, problems };
}
