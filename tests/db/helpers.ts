import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const url = process.env.TEST_SUPABASE_URL ?? "http://127.0.0.1:54321";
const publishableKey = process.env.TEST_SUPABASE_PUBLISHABLE_KEY;
const secretKey = process.env.TEST_SUPABASE_SECRET_KEY;
if (!publishableKey || !secretKey) {
  throw new Error("Set TEST_SUPABASE_PUBLISHABLE_KEY and TEST_SUPABASE_SECRET_KEY from `npx supabase status`.");
}
// These tests write freely, so they only ever run against a local database.
if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) {
  throw new Error("The database tests only run against a local Supabase.");
}

const options = { auth: { persistSession: false, autoRefreshToken: false } };
export const server = createClient(url, secretKey, options);

const PASSWORD = "test-password-1";

export async function must<T>(query: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<NonNullable<T>> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as NonNullable<T>;
}

/** Signs in as someone, returning a client that row-level security applies to. */
export async function person(email: string, usn?: string) {
  const created = await server.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
  if (created.error) throw created.error;
  const id = created.data.user.id;
  await must(server.from("profiles").insert({ id, email, usn }).select());
  const client = createClient(url, publishableKey!, options);
  const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw error;
  return { id, email, client };
}

/** A department of its own per test file, so files can run side by side. */
export async function department() {
  const tag = randomUUID().slice(0, 8);
  const email = (name: string) => `${name}.${tag}@hkbk.edu.in`;
  const code = `T${tag.toUpperCase()}`;
  const emails = {
    rao: email("rao"), sen: email("sen"), klass: email("class"), mentor: email("mentor"), hod: email("hod"),
    accounts: email("accounts"), exam: email("exam"), admin: email("admin"),
  };
  await must(
    server.from("staff_roles").insert([
      ...[emails.rao, emails.sen, emails.klass, emails.mentor].map((e) => ({ email: e, role: "staff", department: code, assigned_by: "test" })),
      { email: emails.hod, role: "hod", department: code, assigned_by: "test" },
      { email: emails.accounts, role: "accounts", department: null, assigned_by: "test" },
      { email: emails.exam, role: "exam", department: null, assigned_by: "test" },
      { email: emails.admin, role: "admin", department: null, assigned_by: "test" },
    ]).select(),
  );
  const section = await must(
    server.from("sections").insert({ department: code, semester: 5, name: "A", class_teacher_email: emails.klass }).select().single(),
  );
  const subjects = await must(
    server.from("subjects").insert([
      { department: code, semester: 5, code: "AI501", name: "ML" },
      { department: code, semester: 5, code: "AI502", name: "NLP" },
    ]).select().order("code"),
  );
  const allotments = await must(
    server.from("allotments").insert(subjects.map((subject, i) => ({
      section_id: section.id, subject_id: subject.id, faculty_email: [emails.rao, emails.sen][i],
    }))).select(),
  );
  const [ml, nlp] = subjects.map((subject) => allotments.find((a) => a.subject_id === subject.id)!.id as string);
  const mark = async (usn: string, percent: number, over: Record<string, unknown> = {}) => {
    for (const allotment of [ml, nlp]) {
      await must(server.rpc("save_attendance", {
        p_allotment: allotment, p_actor: emails.admin,
        p_rows: [{ usn, held: 100, attended: percent, enrolled: true, hold_reason: null, ...over }],
      }));
    }
  };
  let roll = 0;
  return {
    code, section, emails, email, ml, nlp, mark,
    async student(options: { fees?: boolean; mentor?: string; attendance?: number } = {}) {
      roll += 1;
      const usn = `${tag.toUpperCase()}${roll}`;
      const address = email(`student${roll}`);
      await must(server.from("students").insert({
        usn, name: `Student ${roll}`, email: address, section_id: section.id, mentor_email: options.mentor ?? emails.mentor,
      }).select());
      await mark(usn, options.attendance ?? 80);
      if (options.fees !== false) {
        await must(server.from("fee_status").insert({ usn, cleared: true, updated_by: "test" }).select());
      }
      return { usn, ...(await person(address, usn)) };
    },
    apply: (studentId: string) => server.rpc("submit_application", { p_student: studentId }),
  };
}

export async function openWindow() {
  const now = Date.now();
  const { data } = await server.from("exam_windows").select()
    .lte("opens_at", new Date(now).toISOString()).gt("closes_at", new Date(now).toISOString()).maybeSingle();
  if (data) return data;
  const { error } = await server.from("exam_windows").insert({
    name: "Test cycle", opens_at: new Date(now - 60_000).toISOString(),
    closes_at: new Date(now + 3_600_000).toISOString(), created_by: "test",
  });
  // 23P01: another test file opened one first.
  if (error && error.code !== "23P01") throw error;
}

export const request = (id: string) => must(server.from("noc_requests").select().eq("id", id).single());

export async function approvalId(requestId: string, stage: string, subject?: string): Promise<string> {
  let query = server.from("approvals").select("id").eq("request_id", requestId).eq("stage", stage);
  if (subject) query = query.eq("subject_code", subject);
  return (await must(query.single())).id;
}

export async function decide(requestId: string, stage: string, actor: string, decision: string, reason?: string, subject?: string) {
  return server.rpc("decide_approval", {
    p_approval: await approvalId(requestId, stage, subject), p_actor: actor, p_decision: decision, p_reason: reason ?? null,
  });
}
