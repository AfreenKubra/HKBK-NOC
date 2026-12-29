import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Page } from "@/components/page";
import { StaffSelect } from "@/components/staff-select";
import { SelectAll } from "@/components/select-all";
import { unwrap } from "@/lib/action";
import { departmentField, managedDepartment, requireRole } from "@/lib/auth";
import { loadApprovers, loadSections, sectionName } from "@/lib/college";
import { createServiceClient } from "@/lib/supabase/service";
import { showUsn } from "@/lib/usn";
import { changeStudents, importStudents } from "./actions";

export const metadata: Metadata = { title: "Students" };

const PAGE_SIZE = 100;

export default async function StudentsPage({ searchParams }: PageProps<"/admin/students">) {
  const user = await requireRole("hod");
  const own = managedDepartment(user);
  const params = await searchParams;
  const text = (key: string) => (typeof params[key] === "string" ? params[key] : "");
  // PostgREST reads commas, dots and brackets in a filter as syntax.
  const search = text("q").replace(/[^\p{L}\p{N} ]/gu, "").trim();
  const page = Math.max(1, Number.parseInt(text("page")) || 1);
  const [sections, staff] = await Promise.all([loadSections(own), loadApprovers()]);
  const section = sections.find((s) => s.id === text("section"));

  let query = createServiceClient()
    .from("students")
    .select("usn, name, email, mentor_email, section_id, sections!students_section_id_fkey!inner(department)", { count: "exact" });
  if (own) query = query.eq("sections.department", own);
  if (section) query = query.eq("section_id", section.id);
  if (search) query = query.or(`usn.ilike.%${search}%,name.ilike.%${search}%`);
  const result = await query.order("usn").range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  // 416: the page is past the end, after a removal for example.
  const rows = result.status === 416 ? [] : (unwrap(result) ?? []);
  const total = result.count ?? 0;

  const sectionOf = new Map(sections.map((s) => [s.id, sectionName(s)]));
  const nameOf = new Map(staff.map((s) => [s.email, s.name ?? s.email]));
  const pageLink = (to: number) => `?${new URLSearchParams({ q: search, section: section?.id ?? "", page: String(to) })}`;

  return (
    <Page
      title="Students"
      lead="Everyone from first to fourth year. A student signs in with the email listed here."
    >
      <section className="panel">
        <h2>Add or update students</h2>
        <p className="mt-2 max-w-3xl text-soft">
          Copy these columns from Excel or Google Sheets, in this order: USN, name, email, semester, section, mentor email. The mentor
          can be left empty. A USN that is already here is updated, and sections that do not exist yet are created.
        </p>
        <ActionForm action={importStudents} className="mt-4">
          <div className="max-w-40">
            <label htmlFor="department" className="label">Department</label>
            <input id="department" name="department" defaultValue={sections[0]?.department} placeholder="AIML" required className="field" {...departmentField(user)} />
          </div>
          <label htmlFor="rows" className="label mt-4">Students</label>
          <textarea
            id="rows"
            name="rows"
            rows={6}
            required
            spellCheck={false}
            placeholder={"1HK26AI001\tAsha Khan\tasha@hkbk.edu.in\t1\tA\tmentor@hkbk.edu.in"}
            className="field font-mono"
          />
          <button className="btn mt-4">Save students</button>
        </ActionForm>
      </section>

      <section>
        <form className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-64">
            <label htmlFor="q" className="label">Name or USN</label>
            <input id="q" name="q" defaultValue={search} className="field" />
          </div>
          <div>
            <label htmlFor="show-section" className="label">Section</label>
            <select id="show-section" name="section" defaultValue={section?.id ?? ""} className="field">
              <option value="">All</option>
              {sections.map((s) => <option key={s.id} value={s.id}>{sectionName(s)}</option>)}
            </select>
          </div>
          <button className="btn btn-quiet">Show</button>
        </form>

        {rows.length === 0 ? (
          <p className="mt-5">{total === 0 && !search && !section ? "No students yet." : "No students match."}</p>
        ) : (
          <ActionForm id="students" action={changeStudents} resetOnSuccess={false} className="mt-5">
            <SelectAll formId="students" />
            <div className="mt-2 md:border-t-0 border-t-2 border-ink">
              <table className="table">
                <thead>
                  <tr><th><span className="sr-only">Select</span></th><th>Student</th><th>Section</th><th>Email</th><th>Mentor</th></tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.usn}>
                      <td>
                        <label className="-m-2.5 grid size-11 cursor-pointer place-items-center">
                          <input type="checkbox" name="usn" value={row.usn} aria-label={`Select ${row.name}`} className="size-5 cursor-pointer accent-pad" />
                        </label>
                      </td>
                      <td data-l="Student">
                        <span className="font-semibold">{row.name}</span>
                        <span className="block font-mono text-[0.9375rem] text-soft">{showUsn(row.usn)}</span>
                      </td>
                      <td data-l="Section">{sectionOf.get(row.section_id)}</td>
                      <td data-l="Email">{row.email ?? <span className="text-stop">Not added</span>}</td>
                      <td data-l="Mentor">{row.mentor_email ? nameOf.get(row.mentor_email) ?? row.mentor_email : <span className="text-stop">Not set</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="panel mt-6">
            <h2>For the ticked students</h2>
            <div className="mt-4 grid max-w-2xl gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
              <StaffSelect staff={staff} empty="Choose a mentor" name="mentor" aria-label="Mentor" />
              <button name="change" value="mentor" className="btn">Set mentor</button>
              <select name="section" aria-label="Move to section" className="field">
                <option value="">Choose a section, such as next semester&apos;s</option>
                {sections.map((s) => <option key={s.id} value={s.id}>{sectionName(s)}</option>)}
              </select>
              <button name="change" value="move" className="btn btn-quiet">Move</button>
            </div>
            <details className="mt-4">
              <summary className="link inline-flex min-h-11 cursor-pointer list-none items-center">Remove students</summary>
              <p className="text-soft">This also deletes their attendance. NOCs they already applied for stay.</p>
              <button name="change" value="remove" className="btn btn-stop mt-3">Remove the ticked students</button>
            </details>
            </div>
          </ActionForm>
        )}
      </section>
      <nav aria-label="Pages" className="flex items-center gap-4 text-sm">
        {page > 1 && <a className="link inline-flex min-h-11 items-center" href={pageLink(page - 1)}>Previous</a>}
        <span className="text-soft">{total} in total</span>
        {page * PAGE_SIZE < total && <a className="link inline-flex min-h-11 items-center" href={pageLink(page + 1)}>Next</a>}
      </nav>
    </Page>
  );
}
