import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { approvalId, decide, department, must, openWindow, person, request, server } from "./helpers";

let dept: Awaited<ReturnType<typeof department>>;
beforeAll(openWindow);
beforeEach(async () => {
  dept = await department();
});

const totals = (usn: string) => must(server.from("student_attendance").select().eq("usn", usn).single());
const save = (allotment: string, actor: string, usn: string, row: Record<string, unknown>) =>
  server.rpc("save_attendance", { p_allotment: allotment, p_actor: actor, p_rows: [{ usn, held: null, attended: null, enrolled: true, hold_reason: null, ...row }] });
const importStudents = (rows: Record<string, unknown>[]) =>
  server.rpc("import_students", {
    p_actor: dept.emails.admin, p_department: dept.code,
    p_rows: rows.map((row) => ({ name: "New", semester: 5, section: "A", mentor_email: "", ...row })),
  });

describe("final attendance", () => {
  it("rounds the average of the subjects up, then adds credit, as the department's statement does", async () => {
    const { usn } = await dept.student();
    await must(save(dept.ml, dept.emails.rao, usn, { held: 47, attended: 34 })); // 72.34
    await must(save(dept.nlp, dept.emails.sen, usn, { held: 11, attended: 8 })); // 72.73
    expect(await totals(usn)).toMatchObject({ average: 73, final: 73, missing: [] }); // 72.53 -> 73
    await must(save(dept.nlp, dept.emails.sen, usn, { held: 47, attended: 34 }));
    expect((await totals(usn)).final).toBe(73); // 72.34 -> 73
    // Thirds leave a tail of decimals, which must not push a whole number up.
    await must(save(dept.ml, dept.emails.rao, usn, { held: 3, attended: 2 }));
    await must(save(dept.nlp, dept.emails.sen, usn, { held: 6, attended: 5 }));
    expect((await totals(usn)).final).toBe(75);
    await must(save(dept.ml, dept.emails.rao, usn, { held: 47, attended: 34 }));
    await must(save(dept.nlp, dept.emails.sen, usn, { held: 47, attended: 34 }));
    await must(server.from("attendance_credits").insert({ usn, section_id: dept.section.id, medical: 5, updated_by: "test" }).select());
    expect((await totals(usn)).final).toBe(78);
    await must(server.from("attendance_credits").update({ events: 50 }).eq("usn", usn).select());
    expect((await totals(usn)).final).toBe(100);
  });
  it("starts again in a new semester", async () => {
    const { usn } = await dept.student();
    const next = await must(server.from("sections").insert({ department: dept.code, semester: 6, name: "A" }).select().single());
    await must(server.from("subjects").insert({ department: dept.code, semester: 6, code: "AI601", name: "DL" }).select());
    await must(server.from("students").update({ section_id: next.id }).eq("usn", usn).select());
    expect(await totals(usn)).toMatchObject({ average: null, final: null, missing: ["DL"] });
  });
});

describe("entering attendance", () => {
  it("is only for the allotted teacher or an admin", async () => {
    const { usn } = await dept.student();
    const row = { held: 10, attended: 9 };
    for (const other of [dept.emails.sen, dept.emails.klass, dept.emails.accounts]) {
      expect((await save(dept.ml, other, usn, row)).error?.message).toContain("not allotted to you");
    }
    expect((await save(dept.ml, dept.emails.rao, usn, row)).error).toBeNull();
    expect((await save(dept.ml, dept.emails.admin, usn, row)).error).toBeNull();
  });
  it("ignores students of another section, and refuses more attended than held", async () => {
    const other = await department();
    const stranger = await other.student();
    await must(save(dept.ml, dept.emails.rao, stranger.usn, { held: 10, attended: 1 }));
    expect(await must(server.from("attendance").select().eq("usn", stranger.usn).eq("allotment_id", dept.ml))).toHaveLength(0);
    const { usn } = await dept.student();
    expect((await save(dept.ml, dept.emails.rao, usn, { held: 10, attended: 11 })).error?.code).toBe("23514");
  });
  it("lets a student skip an elective, but never a core subject", async () => {
    const student = await dept.student();
    await must(save(dept.nlp, dept.emails.sen, student.usn, { enrolled: false }));
    expect((await totals(student.usn)).missing).toEqual(["NLP"]);
    await must(server.from("subjects").update({ elective: true }).eq("department", dept.code).eq("code", "AI502").select());
    await must(save(dept.nlp, dept.emails.sen, student.usn, { enrolled: false }));
    const id = (await must(dept.apply(student.id))) as string;
    const rows = await must(server.from("approvals").select("subject_code").eq("request_id", id).eq("stage", "subject"));
    expect(rows).toEqual([{ subject_code: "AI501" }]);
  });
});

describe("what stops an application", () => {
  it("names the subjects without attendance or without a teacher", async () => {
    const student = await dept.student();
    await must(save(dept.nlp, dept.emails.sen, student.usn, {}));
    expect((await dept.apply(student.id)).error?.message).toContain("not entered yet for: NLP");
    await must(server.from("subjects").insert({ department: dept.code, semester: 5, code: "AI503", name: "Robotics" }).select());
    expect((await dept.apply(student.id)).error?.message).toContain("No teacher is allotted yet for: Robotics");
  });
  it("asks for a class teacher and a mentor", async () => {
    const student = await dept.student();
    await must(server.from("students").update({ mentor_email: null }).eq("usn", student.usn).select());
    expect((await dept.apply(student.id)).error?.message).toContain("No mentor");
    await must(server.from("staff_roles").delete().eq("email", dept.emails.klass).select());
    expect((await dept.apply(student.id)).error?.message).toContain("No class teacher");
  });
  it("turns away someone who is not in the list", async () => {
    const stranger = await person(dept.email("stranger"));
    expect((await dept.apply(stranger.id)).error?.message).toContain("not in the student list");
  });
});

describe("a hold given before the student applies", () => {
  const reason = "Assignment 2 not submitted";
  it("starts the NOC on hold, and the teacher releases it", async () => {
    const student = await dept.student();
    await must(save(dept.ml, dept.emails.rao, student.usn, { held: 10, attended: 9, hold_reason: reason }));
    const id = (await must(dept.apply(student.id))) as string;
    expect((await request(id)).status).toBe("on_hold");
    const note = await must(server.from("notifications").select("message").eq("user_email", student.email));
    expect(note).toEqual([{ message: expect.stringContaining(reason) }]);
    expect((await decide(id, "subject", dept.emails.sen, "approved", undefined, "AI501")).error?.message).toContain("not assigned");
    expect((await decide(id, "subject", dept.emails.rao, "rejected", "x", "AI501")).error?.message).toContain("no longer waiting");
    expect((await decide(id, "subject", dept.emails.rao, "approved", undefined, "AI501")).error).toBeNull();
    expect((await request(id)).status).toBe("pending_subject");
    const kept = await must(server.from("attendance").select("hold_reason").eq("usn", student.usn).eq("allotment_id", dept.ml).single());
    expect(kept.hold_reason).toBeNull();
  });
  it("waits behind condonation, then takes effect", async () => {
    const student = await dept.student({ attendance: 70 });
    await must(save(dept.ml, dept.emails.rao, student.usn, { held: 100, attended: 70, hold_reason: reason }));
    const id = (await must(dept.apply(student.id))) as string;
    expect((await request(id)).status).toBe("condonation_pending");
    await must(server.rpc("submit_condonation", { p_request: id, p_student: student.id, p_doc_path: "x/y.pdf" }));
    expect((await decide(id, "condonation_class", dept.emails.klass, "approved")).error).toBeNull();
    expect((await decide(id, "condonation_hod", dept.emails.hod, "approved")).error).toBeNull();
    expect((await request(id)).status).toBe("on_hold");
    const { error } = await server.rpc("answer_hold", {
      p_approval: await approvalId(id, "subject", "AI501"), p_student: student.id, p_response: "Done", p_doc_path: null,
    });
    expect(error).toBeNull();
    expect((await request(id)).status).toBe("pending_subject");
  });
});

describe("the student list", () => {
  const usn = (n: number) => `1HK${dept.code.slice(1, 5)}${n}`;
  it("creates sections, updates by USN and keeps a mentor left empty", async () => {
    const first = await importStudents([
      { usn: usn(1), email: dept.email("n1"), mentor_email: dept.emails.mentor },
      { usn: usn(2), email: dept.email("n2"), semester: 3, section: "B" },
    ]);
    expect(first.data).toEqual({ new_sections: "3B" });
    const again = await importStudents([{ usn: usn(1), email: dept.email("n1"), name: "Renamed", semester: 3, section: "B" }]);
    expect(again.data).toEqual({ new_sections: null });
    const row = await must(server.from("students").select("name, mentor_email, sections!students_section_id_fkey(semester)").eq("usn", usn(1)).single());
    expect(row).toEqual({ name: "Renamed", mentor_email: dept.emails.mentor, sections: { semester: 3 } });
  });
  it("saves nothing when a mentor is unknown, a student is staff, or an email is taken", async () => {
    const taken = await dept.student();
    const cases: [Record<string, unknown>, string][] = [
      [{ email: dept.email("n1"), mentor_email: "nobody@hkbk.edu.in" }, "nobody@hkbk.edu.in"],
      [{ email: dept.emails.rao }, "cannot be students"],
      [{ email: taken.email }, taken.usn],
    ];
    for (const [row, message] of cases) {
      const { error } = await importStudents([{ usn: usn(8), email: dept.email("fine") }, { usn: usn(9), ...row }]);
      expect(error?.message).toContain(message);
    }
    expect(await must(server.from("students").select().in("usn", [usn(8), usn(9)]))).toHaveLength(0);
  });
  it("links an account by email, and follows a corrected email", async () => {
    const student = await dept.student();
    const correct = await person(dept.email("correct"));
    await must(server.from("students").update({ email: correct.email }).eq("usn", student.usn).select());
    expect((await server.rpc("link_student", { p_student: correct.id })).data).toBe(student.usn);
    expect((await must(server.from("profiles").select("usn").eq("id", student.id).single())).usn).toBeNull();
    expect((await server.rpc("link_student", { p_student: student.id })).data).toBeNull();
  });
  it("cannot make a student staff, and adding staff keeps a role they have", async () => {
    const add = (email: string) => server.rpc("import_staff", { p_actor: "test", p_department: dept.code, p_rows: [{ name: "Someone", email }] });
    expect((await add((await dept.student()).email)).error?.message).toContain("cannot be staff");
    await must(add(dept.emails.hod));
    const row = await must(server.from("staff_roles").select("role, name").eq("email", dept.emails.hod).single());
    expect(row).toEqual({ role: "hod", name: "Someone" });
  });
});

describe("a section loaded from an attendance statement", () => {
  const load = async () => {
    await must(server.from("allotments").update({ faculty_email: null, sheet_faculty: "Prof. Rao" }).eq("section_id", dept.section.id).select());
    const key = `PENDING-${dept.code}-01`;
    await must(server.from("students").insert({ usn: key, name: "Asha Khan", section_id: dept.section.id }).select());
    await must(save(dept.ml, dept.emails.admin, key, { held: 10, attended: 9 }));
    return { key, usn: `1HK${dept.code.slice(1, 5)}7`, email: dept.email("asha") };
  };
  const add = (faculty: object[], students: object[]) =>
    server.rpc("add_details", { p_actor: dept.emails.admin, p_section: dept.section.id, p_faculty: faculty, p_students: students });

  it("keeps the attendance when the USN is added, and allots the teacher by name", async () => {
    const student = await load();
    expect(await must(server.from("allotment_progress").select("faculty_name").eq("id", dept.ml).single())).toEqual({ faculty_name: "Prof. Rao" });
    await must(add([{ name: "Prof. Rao", email: dept.email("newrao") }], [student]));
    const row = await totals(student.usn);
    expect(row).toMatchObject({ average: 90 });
    const { data } = await server.from("allotments").select("faculty_email").eq("section_id", dept.section.id);
    expect(data).toEqual([{ faculty_email: dept.email("newrao") }, { faculty_email: dept.email("newrao") }]);
  });
  it("is completed by pasting the student list as well", async () => {
    const { usn, email } = await load();
    await must(importStudents([{ usn, email, name: "asha khan" }]));
    expect(await totals(usn)).toMatchObject({ average: 90 });
    expect(await must(server.from("students").select("usn").eq("section_id", dept.section.id))).toEqual([{ usn }]);
  });
  it("refuses an email or USN in use, and saves nothing", async () => {
    const student = await load();
    const taken = await dept.student();
    const teacher = [{ name: "Prof. Rao", email: dept.email("newrao") }];
    expect((await add(teacher, [{ ...student, usn: taken.usn }])).error?.message).toContain(taken.usn);
    expect((await add(teacher, [{ ...student, email: dept.emails.rao }])).error?.message).toContain("cannot be students");
    expect((await add([{ name: "Prof. Rao", email: taken.email }], [])).error?.message).toContain("cannot be staff");
    expect((await server.from("staff_roles").select().eq("email", dept.email("newrao"))).data).toHaveLength(0);
  });
  it("keeps the statement's average until a subject changes", async () => {
    const { key } = await load();
    await must(server.from("attendance_credits").insert({ usn: key, section_id: dept.section.id, medical: 5, statement_average: 70, updated_by: "test" }).select());
    expect(await totals(key)).toMatchObject({ average: 70, final: 75 });
    await must(save(dept.ml, dept.emails.admin, key, { held: 10, attended: 9, hold_reason: "Lab record" }));
    expect((await totals(key)).final).toBe(75);
    await must(save(dept.ml, dept.emails.admin, key, { held: 11, attended: 10 }));
    expect(await totals(key)).toMatchObject({ average: 91, final: 96 });
  });
  it("does not accept an email without a USN", async () => {
    const { key, email } = await load();
    expect((await server.from("students").update({ email }).eq("usn", key)).error?.code).toBe("23514");
  });
});
