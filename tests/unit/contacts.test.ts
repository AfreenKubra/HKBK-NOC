import { describe, expect, it } from "vitest";
import {
  approverEmails, cleanContacts, facultyMissing, facultyToContact, isComplete, pasteStudents, subjectsWithEmails, type Contacts,
} from "@/lib/contacts";
import type { Statement } from "@/lib/sheets/parse";

const statement: Statement = {
  students: [{ name: "Asha Khan", attendance: 84 }, { name: "Bilal .", attendance: 70 }],
  subjects: [
    { code: "M1", name: "Maths", faculty: "Prof. Rao" },
    { code: "M1-LAB", name: "Maths Lab", faculty: "Prof Rao" },
    { code: "I1", name: "IDT Lab", faculty: "" },
  ],
};
const contacts: Contacts = {
  faculty: { "class teacher": "class@hkbk.edu.in", "prof rao": "rao@hkbk.edu.in", "idt lab": "idt@hkbk.edu.in" },
  students: { "asha khan": { usn: "1HK26AI001", email: "asha@hkbk.edu.in", mentorEmail: "mentor@hkbk.edu.in" } },
};
const same = (key: string) => key;

describe("teachers", () => {
  it("lists each person once, and a subject without a teacher by its own name", () => {
    expect(facultyToContact(statement)).toEqual([
      { key: "class teacher", label: "Class teacher", subjects: [] },
      { key: "prof rao", label: "Prof. Rao", subjects: ["Maths", "Maths Lab"] },
      { key: "idt lab", label: "IDT Lab", subjects: ["IDT Lab"] },
    ]);
  });
  it("gives every subject its teacher's email", () => {
    expect(subjectsWithEmails(statement, contacts).map((s) => s.faculty_email)).toEqual([
      "rao@hkbk.edu.in", "rao@hkbk.edu.in", "idt@hkbk.edu.in",
    ]);
  });
  it("names whoever has no email yet", () => {
    expect(facultyMissing(statement, contacts)).toEqual([]);
    expect(facultyMissing(statement, { ...contacts, faculty: { "prof rao": "rao@hkbk.edu.in", "idt lab": "" } })).toEqual(["Class teacher", "IDT Lab"]);
  });
  it("lists each approver once, without empty boxes", () => {
    const more = { faculty: { ...contacts.faculty, x: "" }, students: { ...contacts.students, b: { usn: "", email: "", mentorEmail: "rao@hkbk.edu.in" } } };
    expect(approverEmails(more).sort()).toEqual(["class@hkbk.edu.in", "idt@hkbk.edu.in", "mentor@hkbk.edu.in", "rao@hkbk.edu.in"]);
  });
});

describe("checking what was typed", () => {
  it("tidies case and spaces, and allows empty boxes", () => {
    const { contacts: cleaned, problems } = cleanContacts(
      { faculty: { rao: " Rao@HKBK.edu.in " }, students: { a: { usn: " 1hk26ai001 ", email: "", mentorEmail: "" } } }, same,
    );
    expect(problems).toEqual([]);
    expect(cleaned).toEqual({ faculty: { rao: "rao@hkbk.edu.in" }, students: { a: { usn: "1HK26AI001", email: "", mentorEmail: "" } } });
    expect(isComplete(cleaned.students.a)).toBe(false);
  });
  it("refuses outside emails, bad USNs and anything given twice", () => {
    const asha = contacts.students["asha khan"];
    const { problems } = cleanContacts({ faculty: { rao: "rao@gmail.com" }, students: { asha, bilal: { ...asha, usn: "26" }, chitra: { ...asha, email: "" } } }, same);
    expect(problems).toEqual([
      expect.stringContaining('rao: "rao@gmail.com"'),
      expect.stringContaining('bilal: "26" is not a valid USN'),
      expect.stringContaining("bilal: asha@hkbk.edu.in is also given for asha"),
      expect.stringContaining("chitra: 1HK26AI001 is also given for asha"),
    ]);
  });
});

describe("pasting rows", () => {
  const known = new Set(["asha khan", "bilal"]);
  it("skips the heading, matches names loosely and keeps what an empty cell would erase", () => {
    const pasted = "Name\tUSN\tEmail\tMentor email\r\nASHA KHAN\t\tnew@hkbk.edu.in\t\r\nBilal\t1HK26AI002\n\n";
    expect(pasteStudents(pasted, contacts.students, known)).toEqual({
      count: 2,
      unknown: [],
      students: {
        "asha khan": { usn: "1HK26AI001", email: "new@hkbk.edu.in", mentorEmail: "mentor@hkbk.edu.in" },
        bilal: { usn: "1HK26AI002", email: "", mentorEmail: "" },
      },
    });
  });
  it("reports a name that is not in the attendance sheet", () => {
    expect(pasteStudents("Dev\t1HK26AI009", {}, known)).toEqual({ count: 0, unknown: ["Dev"], students: {} });
  });
});
