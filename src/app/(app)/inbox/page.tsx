import type { Metadata } from "next";
import { ViewTransition } from "react";
import { ActionForm } from "@/components/action-form";
import { Stamper } from "@/components/mark";
import { AttendanceMeter } from "@/components/meter";
import { Page } from "@/components/page";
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

  const later = open.length - reached.length;

  return (
    <Page
      title="To approve"
      lead={later > 0 && `${later} more will reach you after earlier steps.`}
      aside={
        items.length > 0 && (
          <p className="flex items-baseline gap-3 text-pad-pale">
            <span key={items.length} className="arrive text-6xl leading-none font-bold text-white tabular-nums">
              {items.length}
            </span>
            waiting for you
          </p>
        )
      }
    >
      {items.length === 0 && (
        <div className="arrive py-6">
          <Stamper className="w-24" />
          <p className="mt-4 text-xl font-semibold">Nothing is waiting for you.</p>
        </div>
      )}
      {[...groups]
        .sort(([a, listA], [b, listB]) => order(listA) - order(listB) || a.localeCompare(b))
        .map(([title, list]) => (
          // The title is unique, so a group keeps its rows when the one above it empties.
          <Group key={title} id={`group-${title.replace(/\W+/g, "-")}`} title={title} items={list} userEmail={user.email} />
        ))}
      {held.length > 0 && (
        <section>
          <h2>On hold</h2>
          <p className="mt-1 text-soft">These wait for the student to reply. Approve one yourself if it is already settled.</p>
          <ul className="mt-4 border-t-2 border-ink">
            {held.map((item) => (
              <ViewTransition key={item.id} exit="filed" update="row" default="none">
                <li className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b border-rule bg-white py-4">
                  <div>
                    <p className="text-lg leading-snug font-semibold">{item.noc_requests.student_name}</p>
                    <p className="text-soft">
                      <span className="font-mono text-[0.9375rem]">{item.noc_requests.usn}</span>,{" "}
                      {item.stage === "subject" ? item.subject_name : STAGE_LABEL[item.stage]}: {item.reason}
                    </p>
                  </div>
                  <ActionForm action={decide} announce>
                    <Ids item={item} />
                    <button name="decision" value="approved" aria-label={`Approve ${item.noc_requests.student_name} now`} className="btn btn-quiet">
                      Approve now
                    </button>
                  </ActionForm>
                </li>
              </ViewTransition>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}

function Group({ id, title, items, userEmail }: { id: string; title: string; items: Item[]; userEmail: string }) {
  // Condonation is judged one document at a time, never in bulk.
  const bulk = !items[0].stage.startsWith("condonation") && items.length > 1;
  const sorted = [...items].sort((a, b) => a.noc_requests.usn.localeCompare(b.noc_requests.usn));
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b-2 border-ink pb-3">
        <h2>
          {title} <span className="font-normal text-soft">{items.length}</span>
        </h2>
        {bulk && (
          <ActionForm id={id} action={approveSelected} announce resetOnSuccess={false}>
            <div className="flex items-center gap-5">
              <SelectAll formId={id} />
              <button className="btn">Approve selected</button>
            </div>
          </ActionForm>
        )}
      </div>
      <ul>
        {sorted.map((item) => (
          <ViewTransition key={item.id} exit="filed" update="row" default="none">
            <Row item={item} bulkForm={bulk ? id : null} userEmail={userEmail} />
          </ViewTransition>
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
    <li className="flex gap-3 border-b border-rule bg-white py-5">
      {bulkForm && (
        <label className="-m-2.5 grid size-11 shrink-0 cursor-pointer place-items-center self-start">
          <input
            type="checkbox"
            form={bulkForm}
            name="approval"
            value={item.id}
            aria-label={`Select ${request.student_name}`}
            className="size-5 cursor-pointer accent-pad"
          />
        </label>
      )}
      <div className="grid min-w-0 flex-1 gap-x-8 gap-y-4 md:grid-cols-[minmax(0,1fr)_15rem] lg:grid-cols-[minmax(0,1fr)_15rem_auto]">
        <div>
          <p className="text-lg leading-snug font-semibold">{request.student_name}</p>
          <p className="text-soft">
            <span className="font-mono text-[0.9375rem]">{request.usn}</span>, {request.department} {request.semester}
            {request.section_name}
            {shortage && !condonation && ", shortage condoned"}
          </p>
          {item.approver_email !== userEmail && (
            <p className="mt-1 text-sm text-soft">
              Assigned to {item.approver_name || item.approver_email}. You would be deciding as admin.
            </p>
          )}
          {condonation && (
            <a
              href={`/api/documents/${request.id}`}
              target="_blank"
              rel="noreferrer"
              className="link inline-flex min-h-11 items-center"
            >
              Open supporting document
            </a>
          )}
          {item.student_response && (
            <div className="mt-3 max-w-xl rounded-[10px] bg-tint px-4 py-3">
              <p className="text-sm text-soft">{item.decided_by === userEmail ? "You put this on hold" : "Put on hold"}: {item.reason}</p>
              <p className="mt-1">Student replied: {item.student_response}</p>
            </div>
          )}
        </div>
        <AttendanceMeter value={request.attendance_pct} needed={request.attendance_threshold} floor={request.condonation_floor} />
        <div className="flex flex-wrap items-start gap-3 md:col-span-2 lg:col-span-1 lg:has-[details[open]]:col-span-full">
          <ActionForm action={decide} announce>
            <Ids item={item} />
            <button name="decision" value="approved" aria-label={`Approve ${request.student_name}`} className="btn px-7">
              Approve
            </button>
          </ActionForm>
          <details className="group min-w-0 open:basis-full sm:flex-1 sm:open:basis-0">
            <summary aria-label={`Hold or reject ${request.student_name}`} className="btn btn-quiet w-fit list-none">
              Hold or reject
            </summary>
            <ActionForm action={decide} announce className="max-w-lg pt-4">
              <Ids item={item} />
              <label htmlFor={`reason-${item.id}`} className="label">
                Reason, shown to the student
              </label>
              <textarea id={`reason-${item.id}`} name="reason" rows={3} maxLength={500} required className="field" />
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
