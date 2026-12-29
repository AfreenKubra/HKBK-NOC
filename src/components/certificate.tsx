import type { ReactNode } from "react";
import { formatDate } from "@/lib/format";
import { STAGE_LABEL, type Approval, type Decision, type NocRequest } from "@/lib/types";
import { currentStage, decidedBy, isCondonation } from "@/lib/workflow";
import { AttendanceMeter } from "./meter";
import { Line } from "./motion";
import { Rosette } from "./rosette";

const NOTE: Record<Exclude<Decision, "pending">, { text: string; tone: string }> = {
  approved: { text: "Approved", tone: "text-pass" },
  rejected: { text: "Rejected", tone: "text-stop" },
  hold: { text: "On hold", tone: "text-wait" },
};

interface Signature {
  id: string;
  title: string;
  who?: string;
  signed: boolean;
  note: string;
  tone: string;
}

/** The certificate as it is signed. Without a request it shows who will be asked to sign. */
export function Certificate({ request, approvals, qr }: { request: NocRequest | null; approvals: Approval[]; qr: ReactNode }) {
  const signatures = request ? toSignatures(request, approvals) : BLANK;
  const signed = signatures.filter((signature) => signature.signed).length;
  return (
    <section aria-label="Your certificate" className="certificate on-paper">
      <div>
        <div className="relative mx-auto w-56 sm:w-64">
          <Rosette bands={Math.max(signatures.length, 1)} signed={signed} className="w-full text-bottle" />
          {qr && <div className="absolute inset-[29%] bg-white">{qr}</div>}
        </div>
        <p className="mt-6 text-center text-sm text-soft">HKBK College of Engineering</p>
        <h2 className="mt-1 text-center text-3xl sm:text-4xl">No Objection Certificate</h2>
        {request?.noc_number && <p className="mt-3 text-center text-lg tracking-[0.06em]">{request.noc_number}</p>}

        {request && (
          <>
            <div className="mt-8">
              <AttendanceMeter value={request.attendance_pct} needed={request.attendance_threshold} floor={request.condonation_floor} />
            </div>
            <dl className="mt-6 grid grid-cols-3 gap-x-4">
              <Fact label="Fees">
                <span className={request.fees_cleared ? "text-pass" : "text-stop"}>{request.fees_cleared ? "Cleared" : "Due"}</span>
              </Fact>
              <Fact label="Section">
                {request.department} {request.semester}
                {request.section_name}
              </Fact>
              <Fact label="Applied">{formatDate(request.created_at)}</Fact>
            </dl>
          </>
        )}

        {signatures.length > 0 && (
          <>
            <p className="mt-9 flex items-baseline justify-between gap-4 border-b border-ink pb-2">
              <span className="font-serif text-xl">Signatures</span>
              {request && (
                <span className="text-sm text-soft">
                  {signed} of {signatures.length}
                </span>
              )}
            </p>
            <ol>
              {signatures.map((signature, i) => (
                <li key={signature.id} className="relative flex min-h-14 flex-wrap items-center justify-between gap-x-4 py-3">
                  <div className="min-w-0">
                    <p className="leading-snug font-medium">{signature.title}</p>
                    {signature.who && <p className="text-sm [overflow-wrap:anywhere] text-soft">{signature.who}</p>}
                  </div>
                  <p className={`text-sm ${signature.tone}`}>{signature.note}</p>
                  <span className="absolute inset-x-0 bottom-0 bg-rule">
                    <Line drawn={signature.signed} delay={0.3 + i * 0.18} className="bg-pass" />
                  </span>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </section>
  );
}

const BLANK: Signature[] = ["Each subject teacher", "Class teacher", "Mentor", "HOD"].map((title) => ({
  id: title,
  title,
  signed: false,
  note: "Not signed yet",
  tone: "text-soft",
}));

function toSignatures(request: NocRequest, approvals: Approval[]): Signature[] {
  const stage = ["ineligible", "rejected"].includes(request.status) ? null : currentStage(approvals);
  // Nobody has a condonation request until its document is there.
  const waiting = request.status !== "condonation_pending" || request.condonation_doc_path ? stage : null;
  // Either the class teacher or the HOD settles condonation, so until one acts they share a line.
  const condonation = approvals.filter((a) => isCondonation(a.stage));
  const shared = condonation.length === 2 && condonation.every((a) => a.decision === "pending") ? condonation[0] : null;
  // Once one of them has answered, the line of the other, who is no longer needed, is left out.
  const spare = condonation.length === 2 ? condonation.filter((a) => a.decision === "pending" && a !== shared) : [];

  return approvals
    .filter((a) => !spare.includes(a))
    .map((a) => {
      const own = {
        id: a.id,
        title: a === shared ? "Condonation, class teacher or HOD" : a.stage === "subject" ? `${a.subject_code} ${a.subject_name}` : STAGE_LABEL[a.stage],
        who: a === shared ? "Either one can approve" : decidedBy(a),
        signed: a.decision === "approved",
      };
      if (a.decision === "pending") {
        return a.stage === waiting ? { ...own, note: "With them now", tone: "font-medium text-ink" } : { ...own, note: "Not signed yet", tone: "text-soft" };
      }
      const { text, tone } = NOTE[a.decision];
      return { ...own, note: a.decided_at ? `${text} ${formatDate(a.decided_at)}` : text, tone: `font-medium ${tone}` };
    });
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-soft">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}
