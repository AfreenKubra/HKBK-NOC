import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Page } from "@/components/page";
import { unwrap } from "@/lib/action";
import { departmentField, managedDepartment, requireRole } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/service";
import { removeSubject, saveSubjects } from "./actions";

export const metadata: Metadata = { title: "Subjects" };

interface Subject {
  id: string;
  department: string;
  semester: number;
  code: string;
  name: string;
  elective: boolean;
}

export default async function SubjectsPage() {
  const user = await requireRole("hod");
  const own = managedDepartment(user);
  let query = createServiceClient().from("subjects").select().order("department").order("semester").order("code");
  if (own) query = query.eq("department", own);
  const subjects: Subject[] = unwrap(await query) ?? [];
  const groups = Map.groupBy(subjects, (s) => `${s.department} semester ${s.semester}`);

  return (
    <Page
      title="Subjects"
      lead="Every section in a semester takes these subjects and labs. Each one is cleared by its own teacher."
    >
      <section className="panel">
        <h2>Add or update subjects</h2>
        <ActionForm action={saveSubjects} className="mt-4">
          <div className="grid max-w-md gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="department" className="label">Department</label>
              <input id="department" name="department" defaultValue={subjects[0]?.department} placeholder="AIML" required className="field" {...departmentField(user)} />
            </div>
            <div>
              <label htmlFor="semester" className="label">Semester</label>
              <select id="semester" name="semester" required className="field">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n}>{n}</option>)}
              </select>
            </div>
          </div>
          <label htmlFor="rows" className="label mt-4">Subjects and labs, one per line: code, name</label>
          <textarea
            id="rows"
            name="rows"
            rows={6}
            required
            spellCheck={false}
            placeholder={"BAI501, Machine Learning\nBAI515A, Computer Vision, elective"}
            className="field font-mono"
          />
          <p className="mt-2 text-sm text-soft">
            Write “elective” after a third comma if only some students take it. A lab with the same code as its theory paper is saved as
            CODE-LAB.
          </p>
          <button className="btn mt-4">Save subjects</button>
        </ActionForm>
      </section>

      {[...groups].map(([title, list]) => (
        <section key={title}>
          <h2>{title}</h2>
          <ul className="mt-3 border-t-2 border-ink">
            {list.map((subject) => (
              <li key={subject.id} className="flex items-center justify-between gap-x-6 border-b border-rule py-1.5">
                <p>
                  <span className="mr-3 font-mono text-[0.9375rem]">{subject.code}</span>
                  {subject.name}
                  {subject.elective && <span className="text-soft"> (elective)</span>}
                </p>
                <ActionForm
                  action={removeSubject}
                  announce
                  confirm={`Remove ${subject.name}? The attendance entered for it is deleted too, and this cannot be undone.`}
                >
                  <input type="hidden" name="id" value={subject.id} />
                  <button aria-label={`Remove ${subject.name}`} className="link min-h-11 cursor-pointer">Remove</button>
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Page>
  );
}
