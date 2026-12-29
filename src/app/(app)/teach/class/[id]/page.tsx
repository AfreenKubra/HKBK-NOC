import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { AttendanceMeter } from "@/components/meter";
import { Page } from "@/components/page";
import { unwrap } from "@/lib/action";
import { requireRole } from "@/lib/auth";
import { loadSections, sectionName, type StudentAttendance } from "@/lib/college";
import { createServiceClient } from "@/lib/supabase/service";
import { showUsn } from "@/lib/usn";
import { saveCredits } from "../../actions";

export const metadata: Metadata = { title: "Class totals" };

export default async function ClassPage({ params }: PageProps<"/teach/class/[id]">) {
  const user = await requireRole("staff", "hod");
  const { id } = await params;
  const section = (await loadSections()).find((s) => s.id === id);
  if (!section) notFound();
  const canCredit = user.role === "admin" || section.class_teacher_email === user.email;
  // An HOD sees every class in the department, but credit stays with the class teacher.
  if (!canCredit && !(user.role === "hod" && section.department === user.department)) notFound();
  const Credit = canCredit ? "label" : "p";
  const service = createServiceClient();
  const [studentRows, settingsRow] = await Promise.all([
    service.from("student_attendance").select().eq("section_id", id).order("usn"),
    service.from("settings").select().single(),
  ]);
  const students: StudentAttendance[] = unwrap(studentRows) ?? [];
  const settings = unwrap(settingsRow);

  return (
    <Page
      title={sectionName(section)}
      lead={`Final attendance is the average of all subjects, rounded up, plus credit points, as in the department's attendance statement. A NOC needs ${settings.attendance_threshold}%.`}
      back={{ href: "/teach", label: "Back to attendance" }}
    >
      <section>
        <ActionForm action={saveCredits} announce resetOnSuccess={false}>
          <input type="hidden" name="id" value={id} />
          <ul className="border-t-2 border-ink">
            {students.map((student) => (
              <li key={student.usn} className="grid gap-x-8 gap-y-3 border-b border-rule py-4 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1.4fr)] md:items-center">
                <div>
                  <p className="font-semibold">{student.name}</p>
                  <p className="font-mono text-[0.9375rem] text-soft">{showUsn(student.usn)}</p>
                </div>
                <div className="text-sm">
                  {student.final === null ? (
                    <p className="text-soft">No attendance yet</p>
                  ) : (
                    <>
                      <AttendanceMeter value={student.final} needed={settings.attendance_threshold} floor={settings.condonation_floor} />
                      <p className="mt-1.5 text-soft">Average {student.average}% before credit</p>
                    </>
                  )}
                  {student.missing.length > 0 && <p className="text-soft">Not entered: {student.missing.join(", ")}</p>}
                  {student.subjects.filter((s) => s.hold_reason).map((s) => (
                    <p key={s.code} className="text-stop">{s.name}: {s.hold_reason}</p>
                  ))}
                  <details>
                    <summary className="link inline-flex min-h-11 cursor-pointer list-none items-center">By subject</summary>
                    <ul className="space-y-1 pb-1">
                      {student.subjects.map((s) => <li key={s.code}>{s.name}: {s.percent === null ? "not entered" : `${s.percent}%`}</li>)}
                    </ul>
                  </details>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input type="hidden" name="usn" value={student.usn} />
                  <input type="hidden" name="name" value={student.name} />
                  {(["medical", "sports", "events"] as const).map((kind) => (
                    <Credit key={kind} className="text-sm text-soft capitalize">
                      {kind}
                      {canCredit ? (
                        <input name={kind} inputMode="decimal" defaultValue={student[kind] || ""} aria-label={`${kind} credit for ${student.name}`} className="field mt-1 text-ink" />
                      ) : (
                        <span className="block text-base font-medium text-ink">{student[kind] || "None"}</span>
                      )}
                    </Credit>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          {students.length === 0 ? <p className="mt-3">This section has no students yet.</p> : canCredit && (
            <div className="save-bar">
              <button className="btn">Save credit</button>
            </div>
          )}
        </ActionForm>
      </section>
    </Page>
  );
}
