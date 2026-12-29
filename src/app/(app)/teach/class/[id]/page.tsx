import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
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
  const service = createServiceClient();
  const [studentRows, settingsRow] = await Promise.all([
    service.from("student_attendance").select().eq("section_id", id).order("usn"),
    service.from("settings").select().single(),
  ]);
  const students: StudentAttendance[] = unwrap(studentRows) ?? [];
  const settings = unwrap(settingsRow);

  return (
    <>
      <div>
        <Link href="/teach" className="link text-sm">Back to attendance</Link>
        <h1 className="mt-2">{sectionName(section)}</h1>
        <p className="mt-1 text-soft">
          Final attendance is the average of all subjects, rounded up, plus credit points, as in the department&apos;s attendance statement.
          A NOC needs {settings.attendance_threshold}%.
        </p>
      </div>
      <section className="panel">
        <ActionForm action={saveCredits} resetOnSuccess={false}>
          <input type="hidden" name="id" value={id} />
          <ul className="border-t border-ink">
            {students.map((student) => (
              <li key={student.usn} className="grid gap-x-4 gap-y-2 border-b border-rule py-3 md:grid-cols-[1.3fr_1fr_1.5fr] md:items-center">
                <div>
                  <p className="font-medium">{student.name}</p>
                  <p className="font-mono text-sm text-soft">{showUsn(student.usn)}</p>
                </div>
                <div className="text-sm">
                  {student.final === null ? (
                    <p className="text-soft">No attendance yet</p>
                  ) : (
                    <p>
                      Average {student.average}%, final{" "}
                      <strong className={student.final < settings.attendance_threshold ? "text-stop" : "text-pass"}>{student.final}%</strong>
                    </p>
                  )}
                  {student.missing.length > 0 && <p className="text-soft">Not entered: {student.missing.join(", ")}</p>}
                  {student.subjects.filter((s) => s.hold_reason).map((s) => (
                    <p key={s.code} className="text-stop">{s.name}: {s.hold_reason}</p>
                  ))}
                  <details>
                    <summary className="link cursor-pointer">By subject</summary>
                    <ul>
                      {student.subjects.map((s) => <li key={s.code}>{s.name}: {s.percent === null ? "not entered" : `${s.percent}%`}</li>)}
                    </ul>
                  </details>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input type="hidden" name="usn" value={student.usn} />
                  <input type="hidden" name="name" value={student.name} />
                  {(["medical", "sports", "events"] as const).map((kind) => (
                    <label key={kind} className="text-xs text-soft capitalize">
                      {kind}
                      <input name={kind} inputMode="decimal" readOnly={!canCredit} defaultValue={student[kind] || ""} aria-label={`${kind} credit for ${student.name}`} className="field mt-1 text-ink" />
                    </label>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          {students.length === 0 ? <p className="mt-3">This section has no students yet.</p> : canCredit && <button className="btn mt-4">Save credit</button>}
        </ActionForm>
      </section>
    </>
  );
}
