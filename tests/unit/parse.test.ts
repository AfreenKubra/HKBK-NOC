import { describe, expect, it } from "vitest";
import { approverEmails, issuesFor, parseAttendance, parseSection, subjectsFor, type SheetTabs } from "@/lib/sheets/parse";

const students = [
  ["USN", "Name", "Email", "Overall %", "Mentor email"],
  ["1HK22AI001", "Asha", "asha@hkbk.edu.in", 82.5, "mentor@hkbk.edu.in"],
  [" 1hk22ai002 ", "Bilal", "Bilal@HKBK.edu.in ", 70, "mentor@hkbk.edu.in"],
];
const subjects = [
  ["Subject code", "Subject name", "Faculty name", "Faculty email", "Class teacher email"],
  ["AI501", "Machine Learning", "Dr Rao", "rao@hkbk.edu.in", "class@hkbk.edu.in"],
  ["AI511", "Computer Vision", "Dr Sen", "sen@hkbk.edu.in", ""],
];
const tabs = (over: Partial<SheetTabs> = {}): SheetTabs => ({ students, subjects, electives: null, ...over });
const errorsOf = (input: SheetTabs) => parseSection(input).issues.map((issue) => issue.message);
const sheetOf = (input: SheetTabs) => {
  const result = parseSection(input);
  expect(result.issues).toEqual([]);
  return result.sheet;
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
    expect(parseAttendance(["", "absent", 101, -1, null, 80])).toEqual([null, null, null, null, null, 80]);
  });
});

describe("parseSection", () => {
  it("normalises USNs and emails", () => {
    expect(sheetOf(tabs()).students[1]).toMatchObject({ usn: "1HK22AI002", email: "bilal@hkbk.edu.in" });
  });
  it("accepts columns in any order and case", () => {
    const flipped = students.map((row) => [...row].reverse());
    flipped[0] = flipped[0].map((h) => String(h).toUpperCase());
    expect(sheetOf(tabs({ students: flipped })).students[0].attendance).toBe(82.5);
  });
  it("names a missing column", () => {
    expect(errorsOf(tabs({ students: students.map((row) => row.slice(0, 4)) }))).toEqual([
      'Students tab: column "Mentor email" is missing from the first row.',
    ]);
  });
  it("reports empty or outside emails with their row", () => {
    const bad = [...students, ["1HK22AI003", "Chitra", "c@gmail.com", 80, ""]];
    const errors = errorsOf(tabs({ students: bad }));
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain("row 4");
  });
  it("skips blank rows without losing count", () => {
    const gap = [students[0], [], ["bad", "X", "x@hkbk.edu.in", 80, "m@hkbk.edu.in"]];
    expect(errorsOf(tabs({ students: gap }))[0]).toContain("row 3");
  });
  it("rejects two different class teachers", () => {
    const two = subjects.map((row, i) => (i === 2 ? [...row.slice(0, 4), "other@hkbk.edu.in"] : row));
    expect(errorsOf(tabs({ subjects: two }))[0]).toContain("must be the same");
  });
  it("rejects a student listed as an approver", () => {
    const own = subjects.map((row, i) => (i === 2 ? ["AI511", "CV", "Asha", "asha@hkbk.edu.in", ""] : row));
    expect(errorsOf(tabs({ subjects: own }))[0]).toContain("both as a student and as an approver");
  });
  it("rejects duplicate USNs", () => {
    expect(errorsOf(tabs({ students: [...students, students[1]] })).join()).toContain("1HK22AI001 appears more than once");
  });
});

describe("issuesFor", () => {
  it("does not let one student's bad row stop the rest of the class", () => {
    const result = parseSection(tabs({ students: [...students, ["1HK22AI003", "Chitra", "c@hkbk.edu.in", "", "mentor@hkbk.edu.in"]] }));
    expect(issuesFor(result, "1HK22AI001")).toEqual([]);
    expect(issuesFor(result, "1HK22AI003")).toHaveLength(1);
  });
  it("stops everyone when a teacher's email is missing", () => {
    const result = parseSection(tabs({ subjects: [...subjects, ["AI503", "NLP", "Dr X", "", ""]] }));
    expect(issuesFor(result, "1HK22AI001")).toHaveLength(1);
  });
});

describe("electives", () => {
  const electives = [["USN", "Subject code"], ["1HK22AI001", "ai511"]];
  it("asks an elective's teacher only for students who took it", () => {
    const sheet = sheetOf(tabs({ electives }));
    expect(subjectsFor(sheet, "1HK22AI001").map((s) => s.code)).toEqual(["AI501", "AI511"]);
    expect(subjectsFor(sheet, "1HK22AI002").map((s) => s.code)).toEqual(["AI501"]);
  });
  it("rejects a subject code that is not in the Subjects tab", () => {
    expect(errorsOf(tabs({ electives: [...electives, ["1HK22AI002", "AI999"]] }))[0]).toContain("AI999");
  });
});

it("lists each approver once", () => {
  expect(approverEmails(sheetOf(tabs())).sort()).toEqual([
    "class@hkbk.edu.in", "mentor@hkbk.edu.in", "rao@hkbk.edu.in", "sen@hkbk.edu.in",
  ]);
});
