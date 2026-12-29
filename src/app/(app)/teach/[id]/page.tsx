import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Page } from "@/components/page";
import { unwrap } from "@/lib/action";
import { requireRole } from "@/lib/auth";
import type { AttendanceRow } from "@/lib/attendance";
import type { Allotment } from "@/lib/college";
import { createServiceClient } from "@/lib/supabase/service";
import { showUsn } from "@/lib/usn";
import { isUuid } from "@/lib/uuid";
import { saveAttendance } from "../actions";

export const metadata: Metadata = { title: "Enter attendance" };

const COLUMNS = "md:grid-cols-[minmax(0,1fr)_5.5rem_5.5rem_minmax(0,1.4fr)]";

export default async function SubjectPage({ params }: PageProps<"/teach/[id]">) {
  const user = await requireRole("staff", "hod");
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const service = createServiceClient();
  const subject: Allotment | null = unwrap(await service.from("allotment_progress").select().eq("id", id).maybeSingle());
  if (!subject || (user.role !== "admin" && subject.faculty_email !== user.email)) notFound();

  const { section_id } = unwrap(await service.from("allotments").select("section_id").eq("id", id).single())!;
  const [studentRows, savedRows, appliedRows] = await Promise.all([
    service.from("students").select("usn, name").eq("section_id", section_id).order("usn"),
    service.from("attendance").select("usn, held, attended, enrolled, hold_reason").eq("allotment_id", id),
    service
      .from("noc_requests")
      .select("usn, exam_windows!inner(closes_at), approvals!inner(stage, subject_code)")
      .eq("section_id", section_id)
      .eq("approvals.stage", "subject")
      .eq("approvals.subject_code", subject.code)
      .gt("exam_windows.closes_at", new Date().toISOString()),
  ]);
  const students = unwrap(studentRows) ?? [];
  const saved = new Map((unwrap(savedRows) as AttendanceRow[]).map((row) => [row.usn, row]));
  const applied = new Set((unwrap(appliedRows) ?? []).map((row) => row.usn));

  return (
    <Page
      title={`${subject.name}, ${subject.department} ${subject.semester}${subject.section_name}`}
      lead="Type the total classes held and how many each student attended, from the start of the semester. You can change it any time, but a NOC that is already applied for keeps the figure it had."
      back={{ href: "/teach", label: "Back to attendance" }}
    >
      <section className="sheet">
        {students.length === 0 ? (
          <p>This section has no students yet.</p>
        ) : (
          <ActionForm action={saveAttendance} announce resetOnSuccess={false}>
            <input type="hidden" name="id" value={id} />
            <div className="panel max-w-xl">
              <label htmlFor="class_held" className="label">Classes held, for everyone whose Held box is empty</label>
              <input id="class_held" name="class_held" inputMode="numeric" className="field" />
            </div>
            <div aria-hidden="true" className={`mt-8 hidden gap-x-3 pb-2 text-sm font-medium text-soft md:grid ${COLUMNS}`}>
              <span>Student</span>
              <span>Held</span>
              <span>Attended</span>
              <span>Hold the NOC</span>
            </div>
            <ul className="mt-8 border-t border-rule md:mt-0">
              {students.map(({ usn, name }) => {
                const row = saved.get(usn);
                return (
                  <li key={usn} className={`grid grid-cols-2 items-center gap-x-3 gap-y-2 border-b border-rule py-4 md:py-3 ${COLUMNS}`}>
                    <div className="col-span-2 md:col-span-1">
                      <p className="font-medium">{name}</p>
                      <p className="text-[0.9375rem] text-soft">{showUsn(usn)}</p>
                      {subject.elective && (
                        <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
                          <input type="checkbox" name="not_taking" value={usn} defaultChecked={row?.enrolled === false} className="size-5 cursor-pointer accent-ink" />
                          Does not take this elective
                        </label>
                      )}
                    </div>
                    <input type="hidden" name="usn" value={usn} />
                    <input type="hidden" name="name" value={name} />
                    {/* Keyed by the saved value, so the number typed for the whole class shows up after saving. */}
                    <div>
                      <span aria-hidden="true" className="label md:hidden">Held</span>
                      <input key={`held ${row?.held}`} name="held" inputMode="numeric" defaultValue={row?.held ?? ""} placeholder="Held" aria-label={`Classes held for ${name}`} className="field field-box" />
                    </div>
                    <div>
                      <span aria-hidden="true" className="label md:hidden">Attended</span>
                      <input key={`attended ${row?.attended}`} name="attended" inputMode="numeric" defaultValue={row?.attended ?? ""} placeholder="Attended" aria-label={`Classes ${name} attended`} className="field field-box" />
                    </div>
                    <div className="col-span-2 md:col-span-1">
                      {applied.has(usn) ? (
                        <>
                          <input type="hidden" name="hold" value={row?.hold_reason ?? ""} />
                          <p className="text-sm text-soft">Applied. Approve or hold under <Link href="/inbox" className="link">To approve</Link>.</p>
                        </>
                      ) : (
                        <input name="hold" maxLength={500} defaultValue={row?.hold_reason ?? ""} placeholder="Hold the NOC? Write why" aria-label={`Reason to hold the NOC of ${name}`} className="field field-box" />
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-4 text-soft">
              A hold, such as “Assignment 2 not submitted”, is shown to the student straight away. Clear the box to lift it.
            </p>
            <div className="save-bar">
              <button className="btn">Save attendance</button>
            </div>
          </ActionForm>
        )}
      </section>
    </Page>
  );
}
