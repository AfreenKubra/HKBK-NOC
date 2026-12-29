import { beforeAll, describe, expect, it } from "vitest";
import { approvalId, decide, department, must, openWindow, request, server } from "./helpers";

let dept: Awaited<ReturnType<typeof department>>;
beforeAll(async () => {
  await openWindow();
  dept = await department();
});

const applied = async (attendance = 80) => {
  const student = await dept.student({ attendance });
  const id = (await must(dept.apply(student.id))) as string;
  return { student, id };
};
const ok = async (result: PromiseLike<{ error: { message: string } | null }>) => expect((await result).error).toBeNull();
const approveSubjects = async (id: string) => {
  await ok(decide(id, "subject", dept.emails.rao, "approved", undefined, "AI501"));
  await ok(decide(id, "subject", dept.emails.sen, "approved", undefined, "AI502"));
};
const approveAll = async (id: string) => {
  await approveSubjects(id);
  await ok(decide(id, "class", dept.emails.klass, "approved"));
  await ok(decide(id, "mentor", dept.emails.mentor, "approved"));
  await ok(decide(id, "hod", dept.emails.hod, "approved"));
};
const status = async (id: string) => (await request(id)).status;

describe("approval chain", () => {
  it("moves through every stage in order and issues a NOC number at the end", async () => {
    const { student, id } = await applied();
    expect(await status(id)).toBe("pending_subject");
    await ok(decide(id, "subject", dept.emails.rao, "approved", undefined, "AI501"));
    expect(await status(id)).toBe("pending_subject");
    await ok(decide(id, "subject", dept.emails.sen, "approved", undefined, "AI502"));
    expect(await status(id)).toBe("pending_class");
    await ok(decide(id, "class", dept.emails.klass, "approved"));
    expect(await status(id)).toBe("pending_mentor");
    await ok(decide(id, "mentor", dept.emails.mentor, "approved"));
    expect(await status(id)).toBe("pending_hod");
    expect((await request(id)).noc_number).toBeNull();
    await ok(decide(id, "hod", dept.emails.hod, "approved"));
    const done = await request(id);
    expect(done.status).toBe("approved");
    expect(done.noc_number).toMatch(/^NOC-\d{4}-\d{5}$/);

    const audit = await must(server.from("audit_log").select().eq("request_id", id));
    expect(audit).toHaveLength(6);
    // One message per status the student saw: applied, class, mentor, HOD, approved.
    const sent = await must(server.from("notifications").select().eq("user_email", student.email));
    expect(sent).toHaveLength(5);
  });

  it("refuses a later stage before the earlier one is done", async () => {
    const { id } = await applied();
    for (const [stage, who] of [["class", dept.emails.klass], ["mentor", dept.emails.mentor], ["hod", dept.emails.hod]]) {
      expect((await decide(id, stage, who, "approved")).error?.message).toContain("earlier stage");
    }
    await ok(decide(id, "subject", dept.emails.rao, "approved", undefined, "AI501"));
    expect((await decide(id, "class", dept.emails.klass, "approved")).error?.message).toContain("earlier stage");
  });

  it("refuses anyone but the named approver, and roles that may not approve", async () => {
    const { id } = await applied();
    const wrong = await decide(id, "subject", dept.emails.sen, "approved", undefined, "AI501");
    expect(wrong.error?.message).toContain("not assigned to you");
    // The named approver stops counting once their role changes.
    const email = dept.email("switcher");
    await must(server.from("staff_roles").insert({ email, role: "staff", assigned_by: "test" }).select());
    const student = await dept.student({ mentor: email });
    const other = (await must(dept.apply(student.id))) as string;
    await approveSubjects(other);
    await ok(decide(other, "class", dept.emails.klass, "approved"));
    await must(server.from("staff_roles").update({ role: "accounts" }).eq("email", email).select());
    expect((await decide(other, "mentor", email, "approved")).error?.message).toContain("not assigned to you");
  });

  it("does not lose a stage change when the last two teachers approve at once", async () => {
    const requests: Awaited<ReturnType<typeof applied>>[] = [];
    for (let i = 0; i < 8; i++) requests.push(await applied());
    await Promise.all(requests.flatMap(({ id }) => [
      ok(decide(id, "subject", dept.emails.rao, "approved", undefined, "AI501")),
      ok(decide(id, "subject", dept.emails.sen, "approved", undefined, "AI502")),
    ]));
    for (const { id } of requests) expect(await status(id)).toBe("pending_class");
  });

  it("closes on a reject, needs a reason, and takes no further decisions", async () => {
    const { id } = await applied();
    expect((await decide(id, "subject", dept.emails.rao, "rejected", "  ", "AI501")).error?.message).toContain("reason");
    await ok(decide(id, "subject", dept.emails.rao, "rejected", "Lab record missing", "AI501"));
    expect(await status(id)).toBe("rejected");
    expect((await decide(id, "subject", dept.emails.sen, "approved", undefined, "AI502")).error?.message).toContain("closed");
  });
});

describe("an admin", () => {
  it("can decide for any approver, in order, and is named as the one who did", async () => {
    const { id } = await applied();
    const { admin, rao } = dept.emails;
    expect((await decide(id, "hod", admin, "approved")).error?.message).toContain("earlier stage");
    await ok(decide(id, "subject", rao, "approved", undefined, "AI501"));
    await ok(decide(id, "subject", admin, "approved", undefined, "AI502"));
    for (const stage of ["class", "mentor", "hod"]) await ok(decide(id, stage, admin, "approved"));
    expect(await status(id)).toBe("approved");
    const rows = await must(server.from("approvals").select("subject_code, decided_by").eq("request_id", id));
    expect(rows.find((r) => r.subject_code === "AI501")?.decided_by).toBe(rao);
    expect(rows.filter((r) => r.decided_by === admin)).toHaveLength(4);
    const log = await must(server.from("audit_log").select("action").eq("request_id", id).eq("actor_email", admin));
    expect(log.map((r) => r.action)).toContain(`mentor: approved (admin, for ${dept.emails.mentor})`);
    await ok(Promise.resolve(server.rpc("issue_hall_ticket", { p_request: id, p_actor: admin })));
  });

  it("can be the approver someone is given", async () => {
    const student = await dept.student({ mentor: dept.emails.admin });
    const id = (await must(dept.apply(student.id))) as string;
    expect(await status(id)).toBe("pending_subject");
  });
});

describe("holds", () => {
  it("goes back to the same approver once the student replies", async () => {
    const { student, id } = await applied();
    await approveSubjects(id);
    await ok(decide(id, "class", dept.emails.klass, "hold", "Return library books"));
    expect(await status(id)).toBe("on_hold");
    const approval = await approvalId(id, "class");
    expect((await server.rpc("answer_hold", { p_approval: approval, p_student: student.id, p_response: " ", p_doc_path: null })).error).not.toBeNull();
    await ok(Promise.resolve(server.rpc("answer_hold", { p_approval: approval, p_student: student.id, p_response: "Returned", p_doc_path: null })));
    expect(await status(id)).toBe("pending_class");
    await ok(decide(id, "class", dept.emails.klass, "approved"));
    expect(await status(id)).toBe("pending_mentor");
  });

  it("lets other subject teachers carry on, and waits for every hold", async () => {
    const { student, id } = await applied();
    await ok(decide(id, "subject", dept.emails.rao, "hold", "Submit assignment", "AI501"));
    await ok(decide(id, "subject", dept.emails.sen, "hold", "Submit report", "AI502"));
    const answer = async (code: string) => server.rpc("answer_hold", {
      p_approval: await approvalId(id, "subject", code), p_student: student.id, p_response: "Done", p_doc_path: null,
    });
    expect((await answer("AI501")).error).toBeNull();
    expect(await status(id)).toBe("on_hold");
    expect((await answer("AI502")).error).toBeNull();
    expect(await status(id)).toBe("pending_subject");
  });

  it("only takes a reply from the student who owns the request", async () => {
    const { id } = await applied();
    const other = await dept.student();
    await ok(decide(id, "subject", dept.emails.rao, "hold", "See me", "AI501"));
    const { error } = await server.rpc("answer_hold", {
      p_approval: await approvalId(id, "subject", "AI501"), p_student: other.id, p_response: "Hi", p_doc_path: null,
    });
    expect(error?.message).toContain("not found");
  });
});

describe("eligibility", () => {
  it.each([[75, "pending_subject"], [74, "condonation_pending"], [65, "condonation_pending"], [64, "ineligible"]])(
    "puts %s%% attendance in %s", async (attendance, expected) => {
      const { id } = await applied(attendance);
      expect(await status(id)).toBe(expected);
    });

  it("lets a student with unpaid fees apply again once they are cleared", async () => {
    const student = await dept.student({ fees: false });
    const id = (await must(dept.apply(student.id))) as string;
    expect(await status(id)).toBe("ineligible");
    expect(await must(server.from("approvals").select().eq("request_id", id))).toHaveLength(0);
    await must(server.from("fee_status").insert({ usn: student.usn, cleared: true, updated_by: "test" }).select());
    expect((await must(dept.apply(student.id))) as string).toBe(id);
    expect(await status(id)).toBe("pending_subject");
  });

  it("allows one request per window, even on a double click", async () => {
    const student = await dept.student();
    const results = await Promise.all([dept.apply(student.id), dept.apply(student.id), dept.apply(student.id)]);
    expect(results.filter((r) => !r.error)).toHaveLength(1);
    expect(results.find((r) => r.error)?.error?.message).toContain("already applied");
  });

  it("refuses an approver whose role no longer allows it", async () => {
    const student = await dept.student({ mentor: dept.emails.accounts });
    expect((await dept.apply(student.id)).error?.message).toContain(dept.emails.accounts);
  });
});

describe("condonation", () => {
  const waiting = async () => {
    const { student, id } = await applied(70);
    const upload = () => server.rpc("submit_condonation", { p_request: id, p_student: student.id, p_doc_path: "x/y.pdf" });
    return { student, id, upload };
  };
  it("needs a document first, whoever decides", async () => {
    const { student, id, upload } = await waiting();
    expect((await decide(id, "condonation_class", dept.emails.klass, "approved")).error?.message).toContain("not uploaded");
    expect((await decide(id, "condonation_hod", dept.emails.hod, "approved")).error?.message).toContain("not uploaded");
    expect((await upload()).error).toBeNull();
    expect((await upload()).error).not.toBeNull();
    expect((await dept.apply(student.id)).error?.message).toContain("already applied");
    expect((await decide(id, "subject", dept.emails.rao, "approved", undefined, "AI501")).error?.message).toContain("earlier stage");
  });
  it.each([["condonation_class", "klass"], ["condonation_hod", "hod"]] as const)("is settled by %s alone", async (stage, who) => {
    const { id, upload } = await waiting();
    await ok(upload());
    await ok(decide(id, stage, dept.emails[who], "approved"));
    expect(await status(id)).toBe("pending_subject");
    const { data } = await server.from("approvals").select("stage").eq("request_id", id).in("stage", ["condonation_class", "condonation_hod"]);
    expect(data).toEqual([{ stage }]);
    await approveAll(id);
    expect(await status(id)).toBe("approved");
  });
  it("can be held by the HOD and still approved by the class teacher", async () => {
    const { id, upload } = await waiting();
    await ok(upload());
    await ok(decide(id, "condonation_hod", dept.emails.hod, "hold", "Bring the event letter"));
    expect(await status(id)).toBe("on_hold");
    await ok(decide(id, "condonation_class", dept.emails.klass, "approved"));
    expect(await status(id)).toBe("pending_subject");
  });
  it("is closed when either one rejects", async () => {
    const { id, upload } = await waiting();
    await ok(upload());
    await ok(decide(id, "condonation_hod", dept.emails.hod, "rejected", "No reason given"));
    expect(await status(id)).toBe("rejected");
    expect((await decide(id, "condonation_class", dept.emails.klass, "approved")).error?.message).toContain("closed");
  });
});

describe("hall ticket", () => {
  it("is issued once, by the exam section, against an approved NOC", async () => {
    const { id } = await applied();
    const issue = (actor: string) => server.rpc("issue_hall_ticket", { p_request: id, p_actor: actor });
    expect((await issue(dept.emails.exam)).error?.message).toContain("not approved");
    await approveAll(id);
    expect((await issue(dept.emails.accounts)).error?.message).toContain("Only the exam section");
    const both = await Promise.all([issue(dept.emails.exam), issue(dept.emails.exam)]);
    expect(both.filter((r) => !r.error)).toHaveLength(1);
    expect(both.find((r) => r.error)?.error?.message).toContain("already issued");
    expect(await status(id)).toBe("hall_ticket_issued");
  });
});

it("refuses two windows open at the same time", async () => {
  const { error } = await server.from("exam_windows").insert({
    name: "Overlap", opens_at: new Date().toISOString(), closes_at: new Date(Date.now() + 1000).toISOString(), created_by: "test",
  });
  expect(error?.code).toBe("23P01");
});

it("stops counting chat messages at the daily limit", async () => {
  const student = await dept.student();
  const use = async () => (await server.rpc("use_chat_message", { p_user: student.id, p_daily_limit: 2 })).data;
  expect([await use(), await use(), await use()]).toEqual([true, true, false]);
});

it("hands each email to one sender", async () => {
  const { id } = await applied();
  const claim = () => server.rpc("claim_notifications", { p_limit: 10, p_request: id });
  const [a, b] = await Promise.all([claim(), claim()]);
  expect((a.data?.length ?? 0) + (b.data?.length ?? 0)).toBe(1);
});
