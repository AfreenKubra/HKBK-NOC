import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Stamp, StatusText } from "@/components/stamp";
import { unwrap } from "@/lib/action";
import { requireRole } from "@/lib/auth";
import { loadStudentAttendance, type StudentAttendance } from "@/lib/college";
import { formatDateTime } from "@/lib/format";
import { loadStudentRequest } from "@/lib/student";
import { createUserClient } from "@/lib/supabase/server";
import { STAGE_LABEL } from "@/lib/types";
import { canRecheck, decidedBy, nextSteps, STAGE_ROLE } from "@/lib/workflow";
import { answerHold, apply, findMyUsn, uploadCondonation } from "./actions";
import { Chat } from "./chat";

export const metadata: Metadata = { title: "My NOC" };

export default async function StudentPage() {
  const user = await requireRole("student");
  if (!user.usn) {
    return (
      <section className="panel max-w-xl">
        <h1>We could not find your USN</h1>
        <p className="mt-2">
          <strong>{user.email}</strong> is not in the student list yet. Ask your class teacher to have the admin add this exact address, then
          look again. Staff members need a role from the admin instead.
        </p>
        <ActionForm action={findMyUsn} className="mt-4">
          <button className="btn">Look again</button>
        </ActionForm>
      </section>
    );
  }

  const supabase = await createUserClient();
  const [{ window, requestWindow, request, approvals }, notifications, attendance] = await Promise.all([
    loadStudentRequest(user),
    supabase.from("notifications").select("id, message, created_at").order("created_at", { ascending: false }).limit(10),
    loadStudentAttendance(user.usn),
  ]);
  const holds = approvals.filter((a) => a.decision === "hold");
  const rejected = approvals.find((a) => a.decision === "rejected");
  const steps = nextSteps(request, approvals, window);

  return (
    <>
      <section className="panel">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1>No Objection Certificate</h1>
            <p className="mt-1 text-soft">
              {user.name} <span className="font-mono text-ink">{user.usn}</span>
            </p>
          </div>
          <p className="text-sm text-soft">
            {window
              ? `${window.name}: apply before ${formatDateTime(window.closes_at)}`
              : (requestWindow?.name ?? "No application window is open")}
          </p>
        </div>

        <div className="mt-6 border-t border-rule pt-5">
          {request && (
            <p className="text-lg">
              <StatusText status={request.status} />
              {request.noc_number && <span className="ml-3 font-mono text-base">{request.noc_number}</span>}
            </p>
          )}
          {rejected && (
            <p className="mt-2">
              The {STAGE_ROLE[rejected.stage]} wrote: “{rejected.reason}”
            </p>
          )}
          <ul className="mt-2 space-y-1">
            {steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>

          {window && (!request || canRecheck(request)) && (
            <ActionForm action={apply} className="mt-4">
              <button className={request ? "btn btn-quiet" : "btn"}>{request ? "Check again" : "Apply"}</button>
            </ActionForm>
          )}
          {request?.noc_number && (
            <a href={`/api/noc/${request.id}`} className="btn mt-4">
              Download NOC
            </a>
          )}
          {request?.status === "condonation_pending" && !request.condonation_doc_path && (
            <ActionForm action={uploadCondonation} className="mt-5 max-w-md">
              <label htmlFor="document" className="label">
                Supporting document (PDF or JPG, up to 2 MB)
              </label>
              <input id="document" name="document" type="file" accept="application/pdf,image/jpeg" required className="field" />
              <button className="btn mt-3">Request condonation</button>
            </ActionForm>
          )}
          {request?.status !== "rejected" &&
            holds.map((hold) => (
              <ActionForm key={hold.id} action={answerHold} className="mt-5 max-w-xl border-l-4 border-wait pl-4">
                <input type="hidden" name="approval" value={hold.id} />
                <label htmlFor={`response-${hold.id}`} className="label">
                  Reply to the {hold.subject_code} {STAGE_ROLE[hold.stage]}
                </label>
                <textarea id={`response-${hold.id}`} name="response" rows={2} maxLength={1000} required className="field" />
                {hold.stage.startsWith("condonation") && (
                  <div className="mt-3">
                    <label htmlFor={`document-${hold.id}`} className="label">
                      New document, if they asked for one
                    </label>
                    <input id={`document-${hold.id}`} name="document" type="file" accept="application/pdf,image/jpeg" className="field" />
                  </div>
                )}
                <button className="btn mt-3">Send back</button>
              </ActionForm>
            ))}
        </div>
      </section>

      {request && (
        <section className="panel">
          <h2>Clearance slip</h2>
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
            <Fact label="Section" value={`${request.department} ${request.semester}${request.section_name}`} />
            <Fact label="Attendance" value={`${request.attendance_pct}%`} />
            <Fact label="Fees" value={request.fees_cleared ? "Cleared" : "Due"} />
            <Fact label="Applied" value={formatDateTime(request.created_at)} />
          </dl>
          {approvals.length > 0 && (
            <ul className="mt-5 border-t border-ink">
              {approvals.map((approval) => (
                <li key={approval.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-rule py-3">
                  <div>
                    <p className="font-medium">
                      {approval.stage === "subject" ? `${approval.subject_code} ${approval.subject_name}` : STAGE_LABEL[approval.stage]}
                    </p>
                    <p className="text-sm text-soft">{decidedBy(approval)}</p>
                  </div>
                  <Stamp approval={approval} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {attendance && attendance.subjects.length > 0 && <Attendance attendance={attendance} applied={Boolean(request)} />}

      {process.env.GEMINI_API_KEY && <Chat />}

      {(unwrap(notifications) ?? []).length > 0 && (
        <section className="panel">
          <h2>Updates</h2>
          <ul className="mt-3 space-y-3 text-sm">
            {(unwrap(notifications) ?? []).map((n) => (
              <li key={n.id}>
                <p>{n.message}</p>
                <p className="text-soft">{formatDateTime(n.created_at)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Attendance({ attendance, applied }: { attendance: StudentAttendance; applied: boolean }) {
  const credit = attendance.medical + attendance.sports + attendance.events;
  return (
    <section className="panel">
      <h2>Attendance this semester</h2>
      <p className="mt-1 text-soft">
        {attendance.average === null ? (
          "No attendance has been entered yet."
        ) : (
          <>
            <strong className="text-ink">{attendance.final}%</strong>
            {credit > 0 && ` (average ${attendance.average}% plus ${credit} for medical leave, sports or events)`}
            {attendance.missing.length > 0 && ", so far"}
          </>
        )}
      </p>
      <ul className="mt-4 border-t border-ink">
        {attendance.subjects.map((subject) => (
          <li key={subject.code} className="flex flex-wrap justify-between gap-x-6 border-b border-rule py-2 text-sm">
            <span>
              {subject.name}
              {/* Once applied, the clearance slip shows the hold and takes the reply. */}
              {subject.hold_reason && !applied && (
                <span className="block text-stop">
                  {subject.faculty_name ?? "Your teacher"} will hold your NOC: {subject.hold_reason}
                </span>
              )}
            </span>
            <span className="text-soft">
              {subject.percent === null ? "Not entered yet" : `${subject.attended} of ${subject.held}, ${subject.percent}%`}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-soft">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}
