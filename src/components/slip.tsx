import type { ReactNode } from "react";
import { formatDate } from "@/lib/format";
import { STAGE_LABEL, type Approval, type NocRequest } from "@/lib/types";
import { currentStage, decidedBy, isCondonation } from "@/lib/workflow";
import { AttendanceMeter } from "./meter";
import { Stamp } from "./stamp";

/** The certificate as it fills up. Without a request it shows who will be asked to sign. */
export function Slip({ request, approvals, qr }: { request: NocRequest | null; approvals: Approval[]; qr: ReactNode }) {
  const stage = request && ["ineligible", "rejected"].includes(request.status) ? null : currentStage(approvals);
  // Nobody has a condonation request until its document is there.
  const waiting = request?.status !== "condonation_pending" || request.condonation_doc_path ? stage : null;
  // Either the class teacher or the HOD settles condonation, so until one acts they share a line.
  const condonation = approvals.filter((a) => isCondonation(a.stage));
  const shared = condonation.length === 2 && condonation.every((a) => a.decision === "pending") ? condonation[0] : null;
  // Once one of them has answered, the line of the other, who is no longer needed, is left out.
  const spare = condonation.length === 2 ? condonation.filter((a) => a.decision === "pending" && a !== shared) : [];
  const lines = approvals.filter((a) => !spare.includes(a));
  const signed = approvals.filter((a) => a.decision === "approved").length;
  return (
    <section aria-label="Your certificate" className="slip on-paper p-5 sm:p-8">
      <div className="flex items-start justify-between gap-5">
        <div>
          <p className="text-sm text-soft">HKBK College of Engineering</p>
          <h2 className="mt-1 text-2xl font-bold sm:text-3xl">No Objection Certificate</h2>
          {request?.noc_number && <p className="mt-2 font-mono text-lg">{request.noc_number}</p>}
        </div>
        <div className="w-24 shrink-0 sm:w-32">
          {qr ?? (
            <p className="grid aspect-square place-items-center rounded-[4px] border-2 border-dashed border-rule p-2 text-center text-xs leading-tight text-soft">
              QR code when approved
            </p>
          )}
        </div>
      </div>

      {request && (
        <dl className="mt-6 grid grid-cols-3 gap-x-4 gap-y-4 sm:gap-x-6">
          <div className="col-span-3">
            <dt className="text-sm text-soft">Overall attendance</dt>
            <dd>
              <AttendanceMeter value={request.attendance_pct} needed={request.attendance_threshold} floor={request.condonation_floor} />
            </dd>
          </div>
          <Fact label="Fees">
            <span className={request.fees_cleared ? "text-pass" : "text-stop"}>{request.fees_cleared ? "Cleared" : "Due"}</span>
          </Fact>
          <Fact label="Section">
            {request.department} {request.semester}
            {request.section_name}
          </Fact>
          <Fact label="Applied">{formatDate(request.created_at)}</Fact>
        </dl>
      )}

      {(approvals.length > 0 || !request) && (
        <>
          <p className="mt-7 flex items-baseline justify-between gap-4 border-b-2 border-ink pb-2 font-semibold">
            Signatures
            {approvals.length > 0 && (
              <span className="text-sm font-medium text-soft">
                {signed} of {lines.length}
              </span>
            )}
          </p>
          <ul>
            {lines.map((approval, index) => (
              <Line
                key={approval.id}
                title={
                  approval === shared
                    ? "Condonation, class teacher or HOD"
                    : approval.stage === "subject"
                      ? `${approval.subject_code} ${approval.subject_name}`
                      : STAGE_LABEL[approval.stage]
                }
                who={approval === shared ? "Either one can approve" : decidedBy(approval)}
              >
                <Stamp approval={approval} current={approval.stage === waiting} index={index} />
              </Line>
            ))}
            {!request &&
              ["Each subject teacher", "Class teacher", "Mentor", "HOD"].map((title) => (
                <Line key={title} title={title}>
                  <span className="text-sm text-soft">Not signed yet</span>
                </Line>
              ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Line({ title, who, children }: { title: string; who?: string; children: ReactNode }) {
  return (
    <li className="flex min-h-14 items-center justify-between gap-x-4 border-b border-rule py-2.5">
      <div className="min-w-0">
        <p className="leading-snug font-medium">{title}</p>
        {who && <p className="text-sm [overflow-wrap:anywhere] text-soft">{who}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </li>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-soft">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}
