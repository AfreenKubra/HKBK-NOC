import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Page } from "@/components/page";
import { unwrap } from "@/lib/action";
import { departmentField, managedDepartment, requireRole } from "@/lib/auth";
import { loadSections } from "@/lib/college";
import { plural } from "@/lib/format";
import { createServiceClient } from "@/lib/supabase/service";
import { addSection, removeSection, saveSettings } from "./actions";

export const metadata: Metadata = { title: "Sections" };

export default async function AdminPage() {
  const user = await requireRole("hod");
  const service = createServiceClient();
  const [sections, progressRows, settingsRow] = await Promise.all([
    loadSections(managedDepartment(user)),
    service.from("section_progress").select(),
    service.from("settings").select().single(),
  ]);
  const progress = new Map((unwrap(progressRows) ?? []).map((row) => [row.id, row]));
  const settings = unwrap(settingsRow);

  return (
    <Page title={user.role === "admin" ? "Sections and rules" : `${user.department} sections`}>
      <section className="sheet">
        <h2>Setting up a semester</h2>
        <ol className="mt-3 max-w-3xl list-decimal space-y-1.5 pl-5">
          <li>Add your teachers under <Link href="/admin/roles" className="link">Staff</Link>.</li>
          <li>Paste your students under <Link href="/admin/students" className="link">Students</Link>. Their sections appear below.</li>
          <li>Write each semester&apos;s subjects under <Link href="/admin/subjects" className="link">Subjects</Link>.</li>
          <li>Press Choose teachers beside each section. Teachers can then enter attendance.</li>
        </ol>
      </section>

      <section className="sheet">
        <h2>Sections</h2>
        {sections.length === 0 && <p className="mt-2 text-soft">None yet.</p>}
        <ul className="mt-3 border-t border-rule">
          {sections.map((section) => {
            const { students = 0, subjects = 0, without_teacher = 0, without_mentor = 0, without_email = 0 } = progress.get(section.id) ?? {};
            const missing = [
              students === 0 && "no students",
              subjects === 0 && "no subjects",
              without_email > 0 && `${plural(without_email, "student")} without a USN and email`,
              !section.class_teacher_email && "no class teacher",
              without_teacher > 0 && `${plural(without_teacher, "subject")} without a teacher`,
              without_mentor > 0 && `${plural(without_mentor, "student")} without a mentor`,
            ].filter(Boolean);
            return (
              <li key={section.id} className="flex flex-wrap items-center justify-between gap-4 border-b border-rule py-4">
                <div>
                  <p className="text-lg font-medium">{section.department} semester {section.semester}, section {section.name}</p>
                  <p className="text-soft">
                    <Link href={`/admin/students?section=${section.id}`} className="link">{plural(students, "student")}</Link>, {plural(subjects, "subject")}
                  </p>
                  {missing.length > 0 && <p className="text-stop">To do: {missing.join(", ")}</p>}
                </div>
                <div className="flex flex-wrap items-start gap-3">
                  {without_email > 0 && <Link href={`/admin/sections/${section.id}/details`} className="btn">Add missing details</Link>}
                  <Link href={`/admin/sections/${section.id}`} className={without_email > 0 ? "btn btn-quiet" : "btn"}>Choose teachers</Link>
                  {students === 0 && (
                    <ActionForm action={removeSection} announce confirm="Remove this empty section and the teachers chosen for it?">
                      <input type="hidden" name="id" value={section.id} />
                      <button className="btn btn-stop">Remove</button>
                    </ActionForm>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <details className="mt-4">
          <summary className="link inline-flex min-h-11 cursor-pointer list-none items-center">Add an empty section</summary>
          <p className="text-soft">Only needed before moving students into a semester that has no sections yet.</p>
          <ActionForm action={addSection} className="mt-3 max-w-3xl">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field name="department" label="Department" placeholder="AIML" {...departmentField(user)} />
              <Field name="semester" label="Semester" type="number" min={1} max={8} />
              <Field name="name" label="Section" placeholder="A" />
            </div>
            <button className="btn mt-4">Add section</button>
          </ActionForm>
        </details>
      </section>

      {user.role === "admin" && <section className="sheet">
        <h2>Attendance rules</h2>
        <ActionForm action={saveSettings} resetOnSuccess={false} className="mt-4">
          <div className="grid max-w-lg gap-4 sm:grid-cols-2">
            <Field name="attendance_threshold" label="Attendance needed (%)" type="number" step="0.01" min={0} max={100} defaultValue={settings.attendance_threshold} />
            <Field name="condonation_floor" label="Lowest that can be condoned (%)" type="number" step="0.01" min={0} max={100} defaultValue={settings.condonation_floor} />
          </div>
          <button className="btn mt-4">Save rules</button>
        </ActionForm>
      </section>}
    </Page>
  );
}

function Field({ name, label, ...input }: { name: string; label: string } & React.ComponentProps<"input">) {
  return (
    <div>
      <label htmlFor={name} className="label">{label}</label>
      <input id={name} name={name} required className="field" {...input} />
    </div>
  );
}
