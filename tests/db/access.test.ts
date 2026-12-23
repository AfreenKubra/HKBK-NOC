import { beforeAll, describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { decide, department, must, openWindow, person, server } from "./helpers";

type Person = Awaited<ReturnType<typeof person>>;
let a: Awaited<ReturnType<typeof department>>;
let asha: Person;
let bilal: Person;
let ashaRequest: string;
let bilalRequest: string;
const staff: Record<string, Person> = {};

beforeAll(async () => {
  await openWindow();
  a = await department();
  const b = await department();
  asha = await a.student();
  ashaRequest = (await must(a.apply(asha.id))) as string;
  const mentor = a.email("mentor2");
  await must(server.from("staff_roles").insert({ email: mentor, role: "staff", assigned_by: "test" }).select());
  bilal = await a.student({ mentor });
  bilalRequest = (await must(a.apply(bilal.id))) as string;
  for (const key of ["rao", "mentor", "hod", "accounts", "exam", "admin"] as const) staff[key] = await person(a.emails[key]);
  staff.otherHod = await person(b.emails.hod);
});

const visible = async (who: Person) => (await must(who.client.from("noc_requests").select("id"))).map((r) => r.id).sort();

describe("who can read requests", () => {
  it("shows students only their own", async () => {
    expect(await visible(asha)).toEqual([ashaRequest]);
    const rows = await must(asha.client.from("approvals").select("request_id"));
    expect(new Set(rows.map((r) => r.request_id))).toEqual(new Set([ashaRequest]));
  });
  it("shows mentors only their mentees", async () => {
    expect(await visible(staff.mentor)).toEqual([ashaRequest]);
  });
  it("shows subject teachers their students, but only their own approval rows", async () => {
    expect(await visible(staff.rao)).toEqual([ashaRequest, bilalRequest].sort());
    const rows = await must(staff.rao.client.from("approvals").select("approver_email"));
    expect(new Set(rows.map((r) => r.approver_email))).toEqual(new Set([staff.rao.email]));
  });
  it("shows an HOD their department and no other", async () => {
    expect(await visible(staff.hod)).toEqual([ashaRequest, bilalRequest].sort());
    expect(await visible(staff.otherHod)).toEqual([]);
  });
  it("shows accounts no requests, the exam section only issued ones, and an admin all of them", async () => {
    expect(await visible(staff.accounts)).toEqual([]);
    expect(await visible(staff.admin)).toEqual(expect.arrayContaining([ashaRequest, bilalRequest]));
    expect((await must(staff.admin.client.from("approvals").select("id").eq("request_id", ashaRequest))).length).toBeGreaterThan(1);
    expect(await visible(staff.exam)).not.toContain(ashaRequest);
  });
  it("shows only the admin the audit log, and only accounts and admin everyone's fees", async () => {
    expect(await must(asha.client.from("audit_log").select())).toHaveLength(0);
    expect((await must(staff.admin.client.from("audit_log").select().limit(5))).length).toBeGreaterThan(0);
    expect(await must(asha.client.from("fee_status").select())).toHaveLength(1);
    for (const who of [staff.accounts, staff.admin]) {
      expect((await must(who.client.from("fee_status").select())).length).toBeGreaterThan(1);
    }
  });
  it("shows people only their own notifications", async () => {
    const rows = await must(asha.client.from("notifications").select("user_email"));
    expect(new Set(rows.map((r) => r.user_email))).toEqual(new Set([asha.email]));
  });
});

describe("what a browser cannot do", () => {
  it("cannot write to any table", async () => {
    const attempts = [
      asha.client.from("noc_requests").update({ status: "approved" }).eq("id", ashaRequest),
      staff.rao.client.from("approvals").update({ decision: "approved" }).eq("request_id", ashaRequest),
      asha.client.from("staff_roles").insert({ email: asha.email, role: "admin", assigned_by: "me" }),
      asha.client.from("fee_status").update({ cleared: true }).eq("cleared", false),
      asha.client.from("profiles").update({ usn: "1HK22AI999" }).eq("id", asha.id),
      staff.admin.client.from("audit_log").delete().gt("id", 0),
    ];
    for (const attempt of attempts) expect((await attempt).error?.code).toBe("42501");
  });
  it("cannot read or change the college tables, even as staff", async () => {
    for (const table of ["students", "subjects", "allotments", "attendance", "attendance_credits", "subject_attendance", "student_attendance"]) {
      for (const who of [asha, staff.rao, staff.admin]) expect((await who.client.from(table).select()).error?.code).toBe("42501");
    }
    expect((await asha.client.from("attendance").update({ attended: 100 }).eq("usn", "x")).error?.code).toBe("42501");
  });
  it("cannot call the transition functions", async () => {
    const calls = [
      staff.rao.client.rpc("decide_approval", { p_approval: ashaRequest, p_actor: staff.rao.email, p_decision: "approved", p_reason: null }),
      staff.exam.client.rpc("issue_hall_ticket", { p_request: ashaRequest, p_actor: staff.exam.email }),
      asha.client.rpc("claim_notifications", { p_limit: 10 }),
      asha.client.rpc("submit_application", { p_student: asha.id }),
      staff.rao.client.rpc("save_attendance", { p_allotment: a.ml, p_actor: staff.rao.email, p_rows: [] }),
      staff.admin.client.rpc("import_students", { p_actor: "x", p_department: "X", p_rows: [] }),
    ];
    for (const call of calls) expect((await call).error?.code).toBe("42501");
  });
  it("shows nothing to a signed-in account without a profile, or to nobody", async () => {
    const email = `outsider.${a.code.toLowerCase()}@gmail.com`;
    const created = await server.auth.admin.createUser({ email, password: "test-password-1", email_confirm: true });
    expect(created.error).toBeNull();
    const url = process.env.TEST_SUPABASE_URL ?? "http://127.0.0.1:54321";
    const client = createClient(url, process.env.TEST_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
    expect((await client.from("exam_windows").select()).error?.code).toBe("42501");
    expect((await client.auth.signInWithPassword({ email, password: "test-password-1" })).error).toBeNull();
    for (const table of ["exam_windows", "settings", "noc_requests", "approvals", "profiles", "staff_roles"]) {
      expect(await must(client.from(table).select())).toHaveLength(0);
    }
  });
});

it("keeps the audit log append-only for the server too", async () => {
  expect((await server.from("audit_log").delete().gt("id", 0)).error?.code).toBe("42501");
  expect((await server.from("noc_requests").update({ status: "approved" }).eq("id", ashaRequest)).error?.code).toBe("42501");
});

it("takes approval rights away with the role", async () => {
  await must(server.from("staff_roles").delete().eq("email", staff.rao.email).select());
  expect(await visible(staff.rao)).toEqual([]);
  expect((await decide(ashaRequest, "subject", staff.rao.email, "approved", undefined, "AI501")).error).not.toBeNull();
});
