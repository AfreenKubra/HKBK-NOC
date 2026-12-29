import type { Metadata } from "next";
import Link from "next/link";
import { Bar } from "@/components/motion";
import { Page } from "@/components/page";
import { StatusText } from "@/components/status-text";
import { unwrap } from "@/lib/action";
import { requireRole } from "@/lib/auth";
import { createUserClient } from "@/lib/supabase/server";
import { STATUS_LABEL, type Approval, type NocRequest, type RequestStatus } from "@/lib/types";
import { currentStage, decidedBy, isCondonation } from "@/lib/workflow";

export const metadata: Metadata = { title: "Department" };

const PAGE_SIZE = 100;
type Row = NocRequest & { exam_windows: { name: string }; approvals: Approval[] };

export default async function DepartmentPage({ searchParams }: PageProps<"/department">) {
  const user = await requireRole("hod");
  const params = await searchParams;
  const status = typeof params.status === "string" && params.status in STATUS_LABEL ? (params.status as RequestStatus) : "";
  const search = typeof params.q === "string" ? params.q.replace(/[^\p{L}\p{N} ]/gu, "").trim() : "";
  const page = Math.max(1, Number.parseInt(String(params.page ?? "1"), 10) || 1);

  const supabase = await createUserClient();
  let query = supabase
    .from("noc_requests")
    .select("*, exam_windows(name), approvals(*)", { count: "exact" });
  if (user.role !== "admin") query = query.eq("department", user.department!);
  if (status) query = query.eq("status", status);
  if (search) query = query.or(`usn.ilike.%${search}%,student_name.ilike.%${search}%`);
  const statuses = Object.keys(STATUS_LABEL) as RequestStatus[];
  const [result, ...countResults] = await Promise.all([
    query.order("created_at", { ascending: false }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    ...statuses.map((s) => {
      const count = supabase.from("noc_requests").select("id", { count: "exact", head: true }).eq("status", s);
      return user.role === "admin" ? count : count.eq("department", user.department!);
    }),
  ]);
  const counts = statuses.map((s, i) => {
    unwrap(countResults[i]);
    return { status: s, count: countResults[i].count ?? 0 };
  });
  // PGRST103: a page past the end.
  const rows = (result.error?.code === "PGRST103" ? [] : unwrap(result)) as Row[];
  const total = result.count ?? 0;
  const pageLink = (to: number) => `/department?${new URLSearchParams({ status, q: search, page: String(to) })}`;

  return (
    <Page
      title={`${user.role === "admin" ? "All" : user.department} requests`}
      lead={`Every NOC request${user.role === "admin" ? "" : " in your department"}, and whom each one is waiting for.`}
    >
      <Stages counts={counts} selected={status} />
      <form className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-64">
          <label htmlFor="q" className="label">Name or USN</label>
          <input id="q" name="q" defaultValue={search} className="field" />
        </div>
        <div>
          <label htmlFor="status" className="label">Status</label>
          <select id="status" name="status" defaultValue={status} className="field">
            <option value="">All</option>
            {Object.entries(STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </div>
        <button className="btn btn-quiet">Show</button>
      </form>
      <section className="sheet">
        {rows.length === 0 ? (
          <p>No requests match.</p>
        ) : (
          <table className="table">
            <thead>
              <tr><th>Student</th><th>Section</th><th>Attendance</th><th>Status</th><th>Waiting for</th></tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td data-l="Student">
                    <span className="font-medium">{row.student_name}</span>
                    <span className="block text-[0.9375rem] text-soft">{row.usn}</span>
                  </td>
                  <td data-l="Section">{row.semester}{row.section_name}</td>
                  <td data-l="Attendance">{row.attendance_pct}%</td>
                  <td data-l="Status"><StatusText status={row.status} /><span className="block text-soft">{row.exam_windows.name}</span></td>
                  <td data-l="Waiting for"><WaitingFor row={row} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <nav aria-label="Pages" className="flex items-center gap-4 text-sm">
        {page > 1 && <a className="link inline-flex min-h-11 items-center" href={pageLink(page - 1)}>Previous</a>}
        <span className="text-soft">{total} in total</span>
        {page * PAGE_SIZE < total && <a className="link inline-flex min-h-11 items-center" href={pageLink(page + 1)}>Next</a>}
      </nav>
    </Page>
  );
}

/** Where the department's requests are. Each part filters the list below. */
function Stages({ counts, selected }: { counts: { status: RequestStatus; count: number }[]; selected: string }) {
  const present = counts.filter(({ count }) => count > 0);
  if (present.length === 0) return null;
  const tone = (status: RequestStatus) =>
    status === "approved" || status === "hall_ticket_issued"
      ? "bg-pass"
      : status === "rejected"
        ? "bg-stop"
        : status === "on_hold" || status === "ineligible" || status === "condonation_pending"
          ? "bg-wait"
          : "bg-ink";
  const most = Math.max(...present.map(({ count }) => count));
  return (
    <nav aria-label="Requests by status">
      <ul className="gap-x-10 md:columns-2">
        {present.map(({ status, count }) => (
          <li key={status} className="break-inside-avoid border-b border-rule">
            <Link
              href={selected === status ? "/department" : `/department?status=${status}`}
              scroll={false}
              aria-current={selected === status ? "true" : undefined}
              className="grid min-h-12 grid-cols-[12rem_minmax(0,1fr)_2.5rem] items-center gap-3 hover:bg-tint aria-[current]:bg-tint aria-[current]:font-medium"
            >
              {STATUS_LABEL[status]}
              <span aria-hidden="true" className="block h-[3px]">
                <Bar percent={(100 * count) / most} className={tone(status)} />
              </span>
              <span className="text-right font-serif text-2xl tabular-nums">{count}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function WaitingFor({ row }: { row: Row }) {
  if (["approved", "hall_ticket_issued"].includes(row.status)) return null;
  const stopped = row.approvals.filter((a) => a.decision === "hold" || a.decision === "rejected");
  if (stopped.length > 0) {
    return stopped.map((a) => (
      <span key={a.id} className="block">
        {a.decision === "hold" ? "Student, held" : "Rejected"} by {decidedBy(a)}: {a.reason}
      </span>
    ));
  }
  if (row.status === "ineligible" || (row.status === "condonation_pending" && !row.condonation_doc_path)) return "Student";
  const stage = currentStage(row.approvals);
  return row.approvals
    .filter((a) => (a.stage === stage || (stage && isCondonation(stage) && isCondonation(a.stage))) && a.decision === "pending")
    .map((a) => <span key={a.id} className="block">{a.approver_name || a.approver_email}</span>);
}
