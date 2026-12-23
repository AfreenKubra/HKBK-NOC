import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { SelectAll } from "@/components/select-all";
import { unwrap } from "@/lib/action";
import { requireRole } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { STAGE_LABEL, STAGES, type Approval, type NocRequest } from "@/lib/types";
import { isReached } from "@/lib/workflow";
import { approveSelected, decide } from "./actions";

export const metadata: Metadata = { title: "To approve" };
export const maxDuration = 60;

type Item = Approval & { noc_requests: NocRequest & { approvals: Pick<Approval, "stage" | "decision">[] } };

export default async function InboxPage() {
  const user = await requireRole("staff", "hod");
  // Whether it is this person's turn depends on other approvers' rows, which
  // row-level security hides from them, so the server reads and filters here.
  let query = createServiceClient()
    .from("approvals")
    .select("*, noc_requests!inner(*, approvals(stage, decision))")
    .in("decision", ["pending", "hold"])
    .not("noc_requests.status", "in", "(ineligible,rejected,approved,hall_ticket_issued)");
  // An admin can stand in for any approver, so they see everyone's.
  if (user.role !== "admin") query = query.eq("approver_email", user.email);
  const open = unwrap(await query.limit(1000)) as unknown as Item[];
  const reached = open.filter((item) => isReached(item, item.noc_requests.approvals, item.noc_requests));
  const items = reached.filter((item) => item.decision === "pending");
  const held = reached.filter((item) => item.decision === "hold");
  const groups = Map.groupBy(items, (item) =>
    item.stage === "subject" ? `${item.subject_code} ${item.subject_name}` : STAGE_LABEL[item.stage],
  );
  const order = (list: Item[]) => STAGES.indexOf(list[0].stage);

  return (
    <>
      <div>
        <h1>To approve</h1>
        <p className="mt-1 text-soft">
          {items.length === 0
            ? "Nothing is waiting for you."
            : `${items.length} waiting for you.`}
          {open.length > reached.length && ` ${open.length - reached.length} more will reach you after earlier steps.`}
        </p>
      </div>
      {[...groups]
        .sort(([a, listA], [b, listB]) => order(listA) - order(listB) || a.localeCompare(b))
        .map(([title, list], index) => (
          <Group key={title} id={`group-${index}`} title={title} items={list} userEmail={user.email} />
        ))}
      {held.length > 0 && (
        <section className="panel">
          <h2>On hold</h2>
          <p className="mt-1 text-sm text-soft">These wait for the student to reply. Approve one yourself if it is already settled.</p>
          <ul className="mt-4 border-t border-ink">
            {held.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-rule py-3">
                <div>
                  <p className="font-medium">{item.noc_requests.student_name}</p>
                  <p className="text-sm text-soft">
                    <span className="font-mono">{item.noc_requests.usn}</span>,{" "}
                    {item.stage === "subject" ? item.subject_name : STAGE_LABEL[item.stage]}: {item.reason}
                  </p>
                </div>
                <ActionForm action={decide}>
                  <Ids item={item} />
                  <button name="decision" value="approved" className="btn btn-quiet">Approve now</button>
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Group({ id, title, items, userEmail }: { id: string; title: string; items: Item[]; userEmail: string }) {
  // Condonation is judged one document at a time, never in bulk.
  const bulk = !items[0].stage.startsWith("condonation") && items.length > 1;
  const sorted = [...items].sort((a, b) => a.noc_requests.usn.localeCompare(b.noc_requests.usn));
  return (
    <section className="panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2>{title}</h2>
        {bulk && (
          <ActionForm id={id} action={approveSelected} resetOnSuccess={false} className="text-right">
            <div className="flex items-center gap-4">
              <SelectAll formId={id} />
              <button className="btn">Approve selected</button>
            </div>
          </ActionForm>
        )}
      </div>
      <ul className="mt-4 border-t border-ink">
        {sorted.map((item) => (
          <Row key={item.id} item={item} bulkForm={bulk ? id : null} userEmail={userEmail} />
        ))}
      </ul>
    </section>
  );
}

function Row({ item, bulkForm, userEmail }: { item: Item; bulkForm: string | null; userEmail: string }) {
  const request = item.noc_requests;
  const condonation = item.stage.startsWith("condonation");
  const shortage = request.attendance_pct < request.attendance_threshold;
  return (
    <li className="border-b border-rule py-4">
      <div className="flex gap-3">
        {bulkForm && (
          <input
            type="checkbox"
            form={bulkForm}
            name="approval"
            value={item.id}
            aria-label={`Select ${request.student_name}`}
            className="mt-1 size-4 accent-pad"
          />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-medium">{request.student_name}</p>
          <p className="text-sm text-soft">
            <span className="font-mono">{request.usn}</span>, {request.department} {request.semester}
            {request.section_name}, attendance {request.attendance_pct}%
            {shortage && !condonation && " (condoned)"}
          </p>
          {item.approver_email !== userEmail && (
            <p className="text-sm text-soft">Assigned to {item.approver_name || item.approver_email}. You would be deciding as admin.</p>
          )}
          {condonation && (
            <a href={`/api/documents/${request.id}`} target="_blank" rel="noreferrer" className="link mt-1 inline-block text-sm">
              Open supporting document
            </a>
          )}
          {item.student_response && (
            <div className="mt-2 border-l-4 border-wait pl-3 text-sm">
              <p className="text-soft">{item.decided_by === userEmail ? "You put this on hold" : "Put on hold"}: {item.reason}</p>
              <p>Student replied: {item.student_response}</p>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-start gap-3">
            <ActionForm action={decide}>
              <Ids item={item} />
              <button name="decision" value="approved" className="btn">
                Approve
              </button>
            </ActionForm>
            <details className="min-w-0 flex-1">
              <summary className="btn btn-quiet w-fit list-none">Hold or reject</summary>
              <ActionForm action={decide} className="mt-3 max-w-lg">
                <Ids item={item} />
                <label htmlFor={`reason-${item.id}`} className="label">
                  Reason, shown to the student
                </label>
                <textarea id={`reason-${item.id}`} name="reason" rows={2} maxLength={500} required className="field" />
                <p className="mt-2 text-sm text-soft">
                  Hold sends it back to the student, then to you again. Reject closes it for this exam cycle and cannot be undone.
                </p>
                <div className="mt-3 flex gap-3">
                  <button name="decision" value="hold" className="btn btn-quiet">
                    Hold
                  </button>
                  <button name="decision" value="rejected" className="btn btn-stop">
                    Reject
                  </button>
                </div>
              </ActionForm>
            </details>
          </div>
        </div>
      </div>
    </li>
  );
}

function Ids({ item }: { item: Item }) {
  return (
    <>
      <input type="hidden" name="approval" value={item.id} />
      <input type="hidden" name="request" value={item.request_id} />
    </>
  );
}
