import { describe, expect, it } from "vitest";
import { nameKey, parseAttendance, parseStatement, type Rows } from "@/lib/sheets/parse";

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

const read = (rows: Rows = attendance) => parseStatement(rows);

describe("the department's attendance sheet", () => {
  it("takes the final attendance, not the average", () => {
    expect(read().issues).toEqual([]);
    expect(read().statement.students.map((s) => s.attendance)).toEqual([84, 70, 0]);
  });
  it("takes subjects, labs and faculty from the table below, with a lab apart from its theory paper", () => {
    expect(read().statement.subjects).toEqual([
      { code: "1BMATS101", name: "Calculus", faculty: "Prof. Rao" },
      { code: "1BCHES102", name: "Applied Chemistry", faculty: "Prof. Sen A" },
      { code: "1BMATS101-LAB", name: "Maths Lab", faculty: "Prof. Rao" },
    ]);
  });
  it("says which heading is missing", () => {
    expect(read(edited([6, 13, "Total"])).issues[0]).toContain('"Final Attendance"');
  });
  it("notices a subject column that the table below leaves out", () => {
    expect(read(edited([15, 2, ""], [15, 3, ""])).issues[0]).toContain("3 subject columns but 2 subjects");
  });
  it("keeps an unusable final attendance empty instead of refusing the sheet", () => {
    const { statement, issues } = read(edited([10, 13, "#REF!"]));
    expect(issues).toEqual([]);
    expect(statement.students.map((s) => s.attendance)).toEqual([84, null, 0]);
  });
  it("refuses to guess between two students with one name", () => {
    expect(read(edited([11, 2, "asha khan."])).issues[0]).toContain('two students are named "asha khan"');
  });
});

it("matches names whatever their case, dots and spacing", () => {
  expect(nameKey("\nBilal .")).toBe(nameKey("BILAL"));
  expect(nameKey("Prof.Sen  A")).toBe(nameKey("Prof Sen A"));
});
