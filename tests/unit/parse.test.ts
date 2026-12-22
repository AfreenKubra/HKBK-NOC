import { describe, expect, it } from "vitest";
import { approverEmails, issuesFor, parseAttendance, parseSection, subjectsFor, type Rows, type SheetTabs } from "@/lib/sheets/parse";

// Laid out like the department's statement of attendance, with made-up people.
const attendance: Rows = [
  ["HKBK COLLEGE OF ENGINEERING"],
  ["Dept. of Artificial Intelligence & Machine Learning"],
  [],
  ["AY: 2026-27", "", "STATEMENT OF ATTENDANCE"],
  ["SEM: FIRST", "", "Section : A"],
  ["#", "STUDENT NAME", "1BMATS101", "", "1BCHES102", "", "1 BMATS101", "", "Average Attendance", "Medical", "Sports", "Events", "Final Attendance"],
  ["", "", "Maths - 1", "", "Chem", "", "MATHS LAB"],
  ["", "", "NOC: 47", "", "NOC: 42", "", "NOC: 11"],
  [1, "Asha Khan", 44, 94, 34, 81, 10, 91, 84, "", "", "", 84],
  [2, "Bilal .", 33, 70, 29, 69, 7, 64, 68, "", "", 2, 70],
  [3, "\nChitra  N", 0, 0, 0, 0, 0, 0, 0, "", "", "", 0],
  ["", "Faculty Signature"],
  ["", "Sub Name", "Subject Code", "", "Faculty Name", "", "Subject Name", "Subject Code"],
  ["", "Calculus", "1BMATS101", "", "Prof. Rao", "", "Maths Lab", "1 BMATS101", "", "Prof. Rao"],
  ["", "Applied Chemistry", "1BCHES102", "", "Prof. Sen A"],
  [],
  ["Signature of Class Teacher", "", "", "", "Signature of HOD"],
];
const students: Rows = [
  ["Name", "USN", "Email", "Mentor email"],
  ["Asha Khan", "1HK26AI001", "asha@hkbk.edu.in", "mentor@hkbk.edu.in"],
  ["BILAL", " 1hk26ai002 ", "Bilal@HKBK.edu.in ", "mentor@hkbk.edu.in"],
];
const faculty: Rows = [
  ["Name", "Email"],
  ["Prof. Rao", "rao@hkbk.edu.in"],
  ["Prof Sen A", "sen@hkbk.edu.in"],
  ["Class teacher", "class@hkbk.edu.in"],
];
const tabs = (over: Partial<SheetTabs> = {}): SheetTabs => ({ attendance, students, faculty, electives: null, ...over });
const errorsOf = (input: SheetTabs) => parseSection(input).issues.map((issue) => issue.message);
const sheetOf = (input: SheetTabs) => {
  const result = parseSection(input);
  expect(result.issues).toEqual([]);
  return result.sheet;
};
/** A copy of the attendance sheet with some cells changed: [row, column, value], counted from 1. */
const edited = (...changes: [number, number, string | number][]) => {
  const rows = attendance.map((row) => [...row]);
  for (const [row, column, value] of changes) rows[row - 1][column - 1] = value;
  return rows;
};

describe("parseAttendance", () => {
  it("reads plain numbers and typed percentages", () => {
    expect(parseAttendance([82.5, "74%", "69.25 %", 100, 0])).toEqual([82.5, 74, 69.25, 100, 0]);
  });
  it("reads a percent-formatted column as fractions", () => {
    expect(parseAttendance([0.825, 0.75, 1])).toEqual([82.5, 75, 100]);
  });
  it("refuses a stray fraction among whole percentages", () => {
    expect(parseAttendance([82, 0.75])).toEqual([82, null]);
  });
  it("reads 1 as one percent when the column is whole percentages", () => {
    expect(parseAttendance([82, 1])).toEqual([82, 1]);
  });
  it("never rounds up to the threshold", () => {
    expect(parseAttendance([74.996, 80])).toEqual([74.99, 80]);
    expect(parseAttendance([0.74999, 0.8])).toEqual([74.99, 80]);
  });
  it("keeps two-decimal values exact despite floating point", () => {
    expect(parseAttendance([0.5735, 0.29, 0.8])).toEqual([57.35, 29, 80]);
  });
  it("refuses blanks, words and impossible values", () => {
    expect(parseAttendance(["", "#DIV/0!", -1, null, 80])).toEqual([null, null, null, null, 80]);
  });
  it("stops at 100 when extra credit goes past it", () => {
    expect(parseAttendance([98, 103])).toEqual([98, 100]);
  });
});

describe("the department's attendance sheet", () => {
  it("takes the final attendance, not the average", () => {
    expect(sheetOf(tabs()).students.map((s) => s.attendance)).toEqual([84, 70]);
  });
  it("takes subjects, labs and faculty from the table below, with a lab apart from its theory paper", () => {
    expect(sheetOf(tabs()).subjects).toEqual([
      { code: "1BMATS101", name: "Calculus", faculty_name: "Prof. Rao", faculty_email: "rao@hkbk.edu.in" },
      { code: "1BCHES102", name: "Applied Chemistry", faculty_name: "Prof. Sen A", faculty_email: "sen@hkbk.edu.in" },
      { code: "1BMATS101-LAB", name: "Maths Lab", faculty_name: "Prof. Rao", faculty_email: "rao@hkbk.edu.in" },
    ]);
  });
  it("matches names whatever their case, dots and spacing", () => {
    expect(sheetOf(tabs()).students[1]).toMatchObject({ usn: "1HK26AI002", email: "bilal@hkbk.edu.in", attendance: 70 });
  });
  it("lists students who have no contact details, without refusing the sheet", () => {
    expect(parseSection(tabs())).toMatchObject({ issues: [], withoutContact: ["Chitra N"] });
  });
  it("says which heading is missing", () => {
    expect(errorsOf(tabs({ attendance: edited([6, 13, "Total"]) }))[0]).toContain('"Final Attendance"');
  });
  it("names a subject without faculty, and accepts an email listed under the subject instead", () => {
    const blank = edited([14, 10, ""]);
    expect(errorsOf(tabs({ attendance: blank }))).toEqual([expect.stringContaining('no faculty for "Maths Lab"')]);
    const sheet = sheetOf(tabs({ attendance: blank, faculty: [...faculty, ["Maths Lab", "lab@hkbk.edu.in"]] }));
    expect(sheet.subjects[2].faculty_email).toBe("lab@hkbk.edu.in");
  });
  it("notices a subject column that the table below leaves out", () => {
    expect(errorsOf(tabs({ attendance: edited([15, 2, ""], [15, 3, ""]) }))[0]).toContain("3 subject columns but 2 subjects");
  });
  it("stops only the student whose final attendance is unusable", () => {
    const result = parseSection(tabs({ attendance: edited([10, 13, "#REF!"]) }));
    expect(issuesFor(result, "1HK26AI001")).toEqual([]);
    expect(issuesFor(result, "1HK26AI002")[0]).toContain("no usable Final Attendance");
  });
  it("refuses to guess between two students with one name", () => {
    expect(errorsOf(tabs({ attendance: edited([11, 2, "asha khan"]) }))[0]).toContain("more than once");
  });
});

describe("the contacts sheet", () => {
  it("accepts columns in any order and case", () => {
    const flipped = students.map((row) => [...row].reverse());
    flipped[0] = flipped[0].map((h) => String(h).toUpperCase());
    expect(sheetOf(tabs({ students: flipped })).students[0].attendance).toBe(84);
  });
  it("names a missing column", () => {
    expect(errorsOf(tabs({ students: students.map((row) => row.slice(0, 3)) }))).toEqual([
      'Contacts, Students tab: column "Mentor email" is missing from the first row.',
    ]);
  });
  it("reports outside emails and unknown names with their row", () => {
    const errors = errorsOf(tabs({ students: [...students, [], ["Dev", "1HK26AI004", "d@gmail.com", ""]] }));
    expect(errors).toHaveLength(3);
    expect(errors.every((error) => error.includes("row 5"))).toBe(true);
  });
  it("stops everyone when a teacher or the class teacher is missing", () => {
    const result = parseSection(tabs({ faculty: faculty.slice(0, 2) }));
    expect(issuesFor(result, "1HK26AI001")).toEqual([
      expect.stringContaining('"Prof. Sen A" (Applied Chemistry) is missing'),
      expect.stringContaining('"Class teacher"'),
    ]);
  });
  it("rejects one name with two emails", () => {
    expect(errorsOf(tabs({ faculty: [...faculty, ["Prof. Rao", "rao2@hkbk.edu.in"]] }))[0]).toContain("two different emails");
  });
  it("rejects a student listed as an approver", () => {
    const own = faculty.map((row, i) => (i === 1 ? ["Prof. Rao", "asha@hkbk.edu.in"] : row));
    expect(errorsOf(tabs({ faculty: own }))[0]).toContain("both as a student and as an approver");
  });
  it("rejects duplicate USNs", () => {
    expect(errorsOf(tabs({ students: [...students, students[1]] })).join()).toContain("1HK26AI001 appears more than once");
  });
});

describe("electives", () => {
  const electives = [["USN", "Subject code"], ["1HK26AI001", "1bches102"]];
  it("asks an elective's teacher only for students who took it", () => {
    const sheet = sheetOf(tabs({ electives }));
    expect(subjectsFor(sheet, "1HK26AI001").map((s) => s.code)).toEqual(["1BMATS101", "1BCHES102", "1BMATS101-LAB"]);
    expect(subjectsFor(sheet, "1HK26AI002").map((s) => s.code)).toEqual(["1BMATS101", "1BMATS101-LAB"]);
  });
  it("rejects a subject code that is not in the attendance sheet", () => {
    expect(errorsOf(tabs({ electives: [...electives, ["1HK26AI002", "AI999"]] }))[0]).toContain("AI999");
  });
});

it("lists each approver once", () => {
  expect(approverEmails(sheetOf(tabs())).sort()).toEqual([
    "class@hkbk.edu.in", "mentor@hkbk.edu.in", "rao@hkbk.edu.in", "sen@hkbk.edu.in",
  ]);
});
