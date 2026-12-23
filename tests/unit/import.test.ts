import { describe, expect, it } from "vitest";
import { readAttendance, readCredits } from "@/lib/attendance";
import { parseStaff, parseStudents, parseSubjects, readDetails } from "@/lib/import";

describe("pasted students", () => {
  it("reads spreadsheet rows, skipping the heading and empty lines", () => {
    const pasted = "USN\tName\tEmail\tSemester\tSection\tMentor\r\n1hk26ai001\tAsha Khan\tAsha@hkbk.edu.in\t1\ta\tm@hkbk.edu.in\r\n\r\n1HK23AI002\tBilal\tb@hkbk.edu.in\t7\tB";
    expect(parseStudents(pasted)).toEqual({
      problems: [],
      rows: [
        { usn: "1HK26AI001", name: "Asha Khan", email: "asha@hkbk.edu.in", semester: 1, section: "A", mentor_email: "m@hkbk.edu.in" },
        { usn: "1HK23AI002", name: "Bilal", email: "b@hkbk.edu.in", semester: 7, section: "B", mentor_email: "" },
      ],
    });
  });
  it("lists everything wrong, by row", () => {
    const { problems } = parseStudents("26AI1,,x@gmail.com,9,\n1HK26AI001,A,a@hkbk.edu.in,1,A\n1HK26AI001,B,a@hkbk.edu.in,1,A");
    expect(problems).toHaveLength(3);
    expect(problems[0]).toMatch(/^Row 1: "26AI1" is not a valid USN, the name is missing, .*gmail.*"9" is not a semester.*section/);
    expect(problems.slice(1)).toEqual(["USN 1HK26AI001 is listed twice.", "Email a@hkbk.edu.in is listed twice."]);
  });
});

it("reads pasted staff", () => {
  expect(parseStaff("Name,Email\nProf. Rao, Rao@hkbk.edu.in").rows).toEqual([{ name: "Prof. Rao", email: "rao@hkbk.edu.in" }]);
  expect(parseStaff("Rao, rao@gmail.com").problems).toHaveLength(1);
});

describe("pasted subjects", () => {
  it("keeps a lab apart from the theory paper whose code it shares", () => {
    const { rows, problems } = parseSubjects("1BMATS101, Calculus\n1 BMATS101, Maths Lab\nBAI515A, Vision, Elective");
    expect(problems).toEqual([]);
    expect(rows).toEqual([
      { code: "1BMATS101", name: "Calculus", elective: false },
      { code: "1BMATS101-LAB", name: "Maths Lab", elective: false },
      { code: "BAI515A", name: "Vision", elective: true },
    ]);
  });
  it("refuses repeated codes and an unknown third column", () => {
    expect(parseSubjects("A1, Maths\nA1, Physics\nA2, Chemistry, core").problems).toHaveLength(2);
  });
});

describe("the attendance form", () => {
  const read = (rows: [held: string, attended: string, hold?: string][], over: Record<string, string> = {}) => {
    const form = new FormData();
    rows.forEach(([held, attended, hold = ""], i) => {
      for (const [name, value] of Object.entries({ usn: `U${i}`, name: `N${i}`, held, attended, hold })) form.append(name, value);
    });
    for (const [name, value] of Object.entries(over)) form.append(name, value);
    return readAttendance(form);
  };
  it("uses the class total only where Held is empty, and leaves untouched rows empty", () => {
    const { rows, problems } = read([["", "40"], ["11", "10", " Lab record "], ["", ""]], { class_held: "47" });
    expect(problems).toEqual([]);
    expect(rows.map((r) => [r.held, r.attended, r.hold_reason])).toEqual([[47, 40, null], [11, 10, "Lab record"], [null, null, null]]);
  });
  it("records an elective that is not taken, whatever is in the boxes", () => {
    expect(read([["5", "5", "x"]], { not_taking: "U0" }).rows[0]).toEqual({ usn: "U0", held: null, attended: null, enrolled: false, hold_reason: null });
  });
  it("names each student whose numbers cannot be right", () => {
    expect(read([["10", "11"], ["", "5"], ["10", ""], ["ten", "5"], ["0", "0"]]).problems.map((p) => p.slice(0, 2))).toEqual(["N0", "N1", "N2", "N3", "N4"]);
  });
});

it("reads class credit, with empty as none", () => {
  const form = new FormData();
  for (const [name, value] of Object.entries({ usn: "U", name: "N", medical: "5", sports: "", events: "2.5" })) form.append(name, value);
  expect(readCredits(form)).toEqual({ problems: [], rows: [{ usn: "U", medical: 5, sports: 0, events: 2.5 }] });
  form.set("sports", "-1");
  expect(readCredits(form).problems).toHaveLength(1);
});

describe("readDetails", () => {
  const form = (rows: Record<string, string>[]) => {
    const data = new FormData();
    for (const row of rows) for (const [name, value] of Object.entries(row)) data.append(name, value);
    return readDetails(data);
  };
  it("keeps filled rows, tidies them, and skips empty ones", () => {
    expect(
      form([
        { faculty: "Prof. Rao", faculty_email: "Rao@hkbk.edu.in" },
        { faculty: "Prof. Sen", faculty_email: "" },
        { key: "PENDING-1", student: "Asha", usn: "1hk26ai001", email: "asha@hkbk.edu.in" },
        { key: "PENDING-2", student: "Bilal", usn: "", email: "" },
      ]),
    ).toEqual({
      faculty: [{ name: "Prof. Rao", email: "rao@hkbk.edu.in" }],
      students: [{ key: "PENDING-1", usn: "1HK26AI001", email: "asha@hkbk.edu.in" }],
      problems: [],
    });
  });
  it("names the student whose row is half filled or repeated", () => {
    const { problems } = form([
      { key: "PENDING-1", student: "Asha", usn: "1HK26AI001", email: "" },
      { key: "PENDING-2", student: "Bilal", usn: "1HK26AI001", email: "b@hkbk.edu.in" },
    ]);
    expect(problems).toEqual(["Asha: add the email too.", "USN 1HK26AI001 is listed twice."]);
  });
});
