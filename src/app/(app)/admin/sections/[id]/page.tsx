import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { StaffSelect } from "@/components/staff-select";
import { unwrap } from "@/lib/action";
import { managedDepartment, requireRole } from "@/lib/auth";
import { loadApprovers, loadSections } from "@/lib/college";
import { createServiceClient } from "@/lib/supabase/service";
import { saveTeachers } from "./actions";

export const metadata: Metadata = { title: "Teachers of a section" };

export default async function SectionPage({ params }: PageProps<"/admin/sections/[id]">) {
  const user = await requireRole("hod");
  const { id } = await params;
  const section = (await loadSections(managedDepartment(user))).find((s) => s.id === id);
  if (!section) notFound();
  const service = createServiceClient();
  const [staff, subjectRows, allotmentRows] = await Promise.all([
    loadApprovers(),
    service.from("subjects").select("id, code, name").eq("department", section.department).eq("semester", section.semester).order("code"),
    service.from("allotments").select("subject_id, faculty_email, sheet_faculty").eq("section_id", id),
  ]);
  const subjects = unwrap(subjectRows) ?? [];
  const allotted = new Map((unwrap(allotmentRows) ?? []).map((a) => [a.subject_id, a]));

  return (
    <>
      <div>
        <Link href="/admin" className="link text-sm">Back to sections</Link>
        <h1 className="mt-2">{section.department} semester {section.semester}, section {section.name}</h1>
        <p className="mt-1 text-soft">Choose who teaches each subject. They enter its attendance and clear it on the NOC.</p>
      </div>
      <section className="panel">
        <ActionForm action={saveTeachers} resetOnSuccess={false}>
          <input type="hidden" name="id" value={section.id} />
          <div className="grid gap-x-6 gap-y-2 border-b border-ink pb-4 sm:grid-cols-2 sm:items-center">
            <label htmlFor="class_teacher" className="font-medium">Class teacher</label>
            <StaffSelect id="class_teacher" name="class_teacher" staff={staff} empty="Not chosen" defaultValue={section.class_teacher_email ?? ""} />
          </div>
          {subjects.length === 0 && (
            <p className="mt-4">
              Semester {section.semester} has no subjects yet. <Link href="/admin/subjects" className="link">Add them</Link>, then come back.
            </p>
          )}
          <ul>
            {subjects.map((subject) => {
              const { faculty_email, sheet_faculty } = allotted.get(subject.id) ?? {};
              const empty = sheet_faculty ? `Not chosen (${sheet_faculty} in the attendance sheet)` : "Not chosen";
              return (
                <li key={subject.id} className="grid gap-x-6 gap-y-2 border-b border-rule py-3 sm:grid-cols-2 sm:items-center">
                  <label htmlFor={subject.id}>
                    <span className="font-medium">{subject.name}</span>
                    <span className="block font-mono text-sm text-soft">{subject.code}</span>
                  </label>
                  <input type="hidden" name="subject" value={subject.id} />
                  <StaffSelect id={subject.id} name="teacher" staff={staff} empty={empty} defaultValue={faculty_email ?? ""} />
                </li>
              );
            })}
          </ul>
          <button className="btn mt-4">Save teachers</button>
        </ActionForm>
      </section>
    </>
  );
}
