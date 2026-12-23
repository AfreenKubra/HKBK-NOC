import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { unwrap } from "@/lib/action";
import { requireRole } from "@/lib/auth";
import type { AttendanceRow } from "@/lib/attendance";
import type { Allotment } from "@/lib/college";
import { createServiceClient } from "@/lib/supabase/service";
import { showUsn } from "@/lib/usn";
import { isUuid } from "@/lib/uuid";
import { saveAttendance } from "../actions";

export const metadata: Metadata = { title: "Enter attendance" };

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
    <>
      <div>
        <Link href="/teach" className="link text-sm">Back to attendance</Link>
        <h1 className="mt-2">{subject.name}, {subject.department} {subject.semester}{subject.section_name}</h1>
        <p className="mt-1 text-soft">
          Type the total classes held and how many each student attended, from the start of the semester. You can change it any time, but
          a NOC that is already applied for keeps the figure it had.
        </p>
      </div>
      <section className="panel">
        {students.length === 0 ? (
          <p>This section has no students yet.</p>
        ) : (
          <ActionForm action={saveAttendance} resetOnSuccess={false}>
            <input type="hidden" name="id" value={id} />
            <div className="max-w-xs">
              <label htmlFor="class_held" className="label">Classes held, for everyone whose Held box is empty</label>
              <input id="class_held" name="class_held" inputMode="numeric" className="field" />
            </div>
            <ul className="mt-5 border-t border-ink">
              {students.map(({ usn, name }) => {
                const row = saved.get(usn);
                return (
                  <li key={usn} className="grid grid-cols-2 items-center gap-x-3 gap-y-2 border-b border-rule py-3 md:grid-cols-[1fr_5.5rem_5.5rem_1.4fr]">
                    <div className="col-span-2 md:col-span-1">
                      <p className="font-medium">{name}</p>
                      <p className="font-mono text-sm text-soft">{showUsn(usn)}</p>
                      {subject.elective && (
                        <label className="mt-1 flex items-center gap-2 text-sm">
                          <input type="checkbox" name="not_taking" value={usn} defaultChecked={row?.enrolled === false} className="size-4 accent-pad" />
                          Does not take this elective
                        </label>
                      )}
                    </div>
                    <input type="hidden" name="usn" value={usn} />
                    <input type="hidden" name="name" value={name} />
                    {/* Keyed by the saved value, so the number typed for the whole class shows up after saving. */}
                    <input key={`held ${row?.held}`} name="held" inputMode="numeric" defaultValue={row?.held ?? ""} placeholder="Held" aria-label={`Classes held for ${name}`} className="field" />
                    <input key={`attended ${row?.attended}`} name="attended" inputMode="numeric" defaultValue={row?.attended ?? ""} placeholder="Attended" aria-label={`Classes ${name} attended`} className="field" />
                    <div className="col-span-2 md:col-span-1">
                      {applied.has(usn) ? (
                        <>
                          <input type="hidden" name="hold" value={row?.hold_reason ?? ""} />
                          <p className="text-sm text-soft">Applied. Approve or hold under <Link href="/inbox" className="link">To approve</Link>.</p>
                        </>
                      ) : (
                        <input name="hold" maxLength={500} defaultValue={row?.hold_reason ?? ""} placeholder="Hold the NOC? Write why" aria-label={`Reason to hold the NOC of ${name}`} className="field" />
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-sm text-soft">
              A hold, such as “Assignment 2 not submitted”, is shown to the student straight away. Clear the box to lift it.
            </p>
            <button className="btn mt-4">Save attendance</button>
          </ActionForm>
        )}
      </section>
    </>
  );
}
