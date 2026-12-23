import type { Metadata } from "next";
import { ViewTransition } from "react";
import { ActionForm } from "@/components/action-form";
import { Page } from "@/components/page";
import { Qr } from "@/components/qr";
import { RefreshOnReturn } from "@/components/refresh-on-return";
import { Slip } from "@/components/slip";
import { unwrap } from "@/lib/action";
import { requireRole } from "@/lib/auth";
import { loadStudentAttendance, type StudentAttendance } from "@/lib/college";
import { formatDateTime } from "@/lib/format";
import { verifyUrl } from "@/lib/signature";
import { loadStudentRequest } from "@/lib/student";
import { createUserClient } from "@/lib/supabase/server";
import type { NocRequest } from "@/lib/types";
import { canRecheck, nextSteps, STAGE_ROLE } from "@/lib/workflow";
import { answerHold, apply, findMyUsn, uploadCondonation } from "./actions";
import { Chat } from "./chat";

export const metadata: Metadata = { title: "My NOC" };

export default async function StudentPage() {
  const user = await requireRole("student");
  if (!user.usn) {
    return (
      <Page
        title="We could not find your USN"
        lead={
          <>
            <strong className="text-white">{user.email}</strong> is not in the student list yet.
          </>
        }
      >
        <section className="max-w-xl">
          <p>
            Ask your class teacher to have the admin add this exact address, then look again. Staff members need a role from the admin instead.
          </p>
          <ActionForm action={findMyUsn} announce className="mt-5">
            <button className="btn">Look again</button>
          </ActionForm>
        </section>
      </Page>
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

  const applying = window && (!request || canRecheck(request));
  const uploading = request?.status === "condonation_pending" && !request.condonation_doc_path;
  const replying = request?.status === "rejected" ? [] : holds;
  const yourTurn = uploading || replying.length > 0 || request?.status === "ineligible";
  const updates = unwrap(notifications) ?? [];
  const hasMore = Boolean(process.env.GEMINI_API_KEY) || updates.length > 0 || Boolean(attendance?.subjects.length);

  return (
    <ViewTransition enter="page" exit="page" default="none">
      <div>
        <RefreshOnReturn />
        <div className={`on-colour bg-pad text-white ${hasMore ? "" : "min-h-[calc(100dvh-3.5rem)]"}`}>
          <div className="wrap grid items-start gap-x-14 gap-y-10 pt-6 pb-14 sm:pt-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
            <div className="lg:sticky lg:top-8">
              <p className="text-pad-pale">
                {user.name} <span className="font-mono text-white">{user.usn}</span>
              </p>
              <h1 className="mt-3">{headline(request, Boolean(window), Boolean(uploading))}</h1>
              <p className="mt-3 text-pad-pale">
                {window && applying
                  ? `${window.name}: apply before ${formatDateTime(window.closes_at)}`
                  : (requestWindow?.name ?? window?.name ?? "No application window is open")}
              </p>

              <div className={yourTurn ? "arrive on-paper mt-7 rounded-2xl bg-copy p-5 text-ink sm:p-6" : "mt-7 text-lg"}>
                {rejected && (
                  <p className="mb-3">
                    The {STAGE_ROLE[rejected.stage]} wrote: “{rejected.reason}”
                  </p>
                )}
                <ul className="space-y-2">
                  {steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ul>

                {request?.noc_number && (
                  <a href={`/api/noc/${request.id}`} className="btn btn-paper mt-5 min-h-13 px-6 text-lg">
                    Download NOC
                  </a>
                )}
                {uploading && (
                  <ActionForm action={uploadCondonation} announce className="mt-5">
                    <label htmlFor="document" className="label">
                      Supporting document (PDF or JPG, up to 2 MB)
                    </label>
                    <input id="document" name="document" type="file" accept="application/pdf,image/jpeg" required className="field" />
                    <button className="btn mt-3">Request condonation</button>
                  </ActionForm>
                )}
                {applying && (
                  <ActionForm action={apply} announce className="mt-5">
                    <button className={request ? `btn ${uploading ? "btn-quiet" : ""}` : "btn btn-paper min-h-13 px-8 text-lg"}>{request ? "Check again" : "Apply"}</button>
                  </ActionForm>
                )}
                {replying.map((hold) => (
                  <ActionForm key={hold.id} action={answerHold} announce className="mt-5 border-t border-copy-deep pt-5">
                    <input type="hidden" name="approval" value={hold.id} />
                    <label htmlFor={`response-${hold.id}`} className="label">
                      Reply to the {hold.subject_code} {STAGE_ROLE[hold.stage]}
                    </label>
                    <textarea id={`response-${hold.id}`} name="response" rows={3} maxLength={1000} required className="field" />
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
            </div>

            <div className="pr-2.5">
              <Slip
                request={request}
                approvals={approvals}
                qr={request?.noc_number && <Qr value={verifyUrl(request.id, request.noc_number)} label="QR code that opens the live record" />}
              />
            </div>
          </div>
        </div>

        {hasMore && (
          <div className="wrap grid items-start gap-x-14 gap-y-10 py-10 lg:grid-cols-2">
            {attendance && attendance.subjects.length > 0 && <Attendance attendance={attendance} applied={Boolean(request)} />}
            {updates.length > 0 && (
              <section>
                <h2>Updates</h2>
                <ul className="mt-3">
                  {updates.map((n) => (
                    <li key={n.id} className="border-b border-rule py-3">
                      <p>{n.message}</p>
                      <p className="text-sm text-soft">{formatDateTime(n.created_at)}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {process.env.GEMINI_API_KEY && <Chat />}
          </div>
        )}
      </div>
    </ViewTransition>
  );
}

function Attendance({ attendance, applied }: { attendance: StudentAttendance; applied: boolean }) {
  const credit = attendance.medical + attendance.sports + attendance.events;
  return (
    <section>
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
      <ul className="mt-3 border-t-2 border-ink">
        {attendance.subjects.map((subject) => (
          <li key={subject.code} className="border-b border-rule py-3">
            <p className="flex flex-wrap justify-between gap-x-6">
              <span className="font-medium">{subject.name}</span>
              <span className="text-soft">
                {subject.percent === null ? "Not entered yet" : `${subject.attended} of ${subject.held}, ${subject.percent}%`}
              </span>
            </p>
            {/* Once applied, the certificate shows the hold and the box beside it takes the reply. */}
            {subject.hold_reason && !applied && (
              <p className="mt-2 rounded-[10px] bg-copy px-4 py-2.5">
                {subject.faculty_name ?? "Your teacher"} will hold your NOC: {subject.hold_reason}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The one line a student opens this page for. */
function headline(request: NocRequest | null, open: boolean, needsDocument: boolean): string {
  if (!request) return open ? "Apply for your NOC" : "Applications are closed";
  switch (request.status) {
    case "ineligible":
      return "You cannot get a NOC yet";
    case "condonation_pending":
      return needsDocument ? "Ask for condonation" : "Your condonation is being reviewed";
    case "pending_subject":
      return "With your subject teachers";
    case "pending_class":
      return "With your class teacher";
    case "pending_mentor":
      return "With your mentor";
    case "pending_hod":
      return "With your HOD";
    case "on_hold":
      return "Your reply is needed";
    case "rejected":
      return "Your NOC was rejected";
    case "approved":
      return "Your NOC is approved";
    case "hall_ticket_issued":
      return "Your hall ticket is issued";
  }
}
