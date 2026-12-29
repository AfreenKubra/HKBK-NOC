import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { unwrap } from "@/lib/action";
import { managedDepartment, requireRole } from "@/lib/auth";
import { loadSections, sectionName } from "@/lib/college";
import { createServiceClient } from "@/lib/supabase/service";
import { addDetails } from "./actions";

export const metadata: Metadata = { title: "Add missing details" };

export default async function DetailsPage({ params }: PageProps<"/admin/sections/[id]/details">) {
  const user = await requireRole("hod");
  const { id } = await params;
  const section = (await loadSections(managedDepartment(user))).find((s) => s.id === id);
  if (!section) notFound();
  const service = createServiceClient();
  const [studentRows, allotmentRows] = await Promise.all([
    service.from("students").select("usn, name").eq("section_id", id).is("email", null).order("usn"),
    service.from("allotments").select("sheet_faculty, subjects(code, name)").eq("section_id", id).is("faculty_email", null).not("sheet_faculty", "is", null),
  ]);
  const students = unwrap(studentRows) ?? [];
  const taught = new Map<string, string[]>();
  for (const row of ((unwrap(allotmentRows) ?? []) as unknown as { sheet_faculty: string; subjects: { code: string; name: string } }[]).sort((a, b) => a.subjects.code.localeCompare(b.subjects.code))) {
    taught.set(row.sheet_faculty, [...(taught.get(row.sheet_faculty) ?? []), row.subjects.name]);
  }

  return (
    <>
      <div>
        <Link href="/admin" className="link text-sm">Back to sections</Link>
        <h1 className="mt-2">{sectionName(section)}: add missing details</h1>
        <p className="mt-1 text-soft">
          The attendance sheet has names only. Fill in as many as you know and save. You can come back for the rest.
        </p>
      </div>
      {taught.size === 0 && students.length === 0 && <p className="panel">Nothing is missing here.</p>}
      {(taught.size > 0 || students.length > 0) && (
        <ActionForm action={addDetails} resetOnSuccess={false}>
          <input type="hidden" name="id" value={id} />
          {taught.size > 0 && (
            <section className="panel">
              <h2>Teachers</h2>
              <ul className="mt-3 border-t border-ink">
                {[...taught].map(([name, subjects]) => (
                  <li key={name} className="grid gap-x-6 gap-y-2 border-b border-rule py-3 sm:grid-cols-2 sm:items-center">
                    <div>
                      <p className="font-medium">{name}</p>
                      <p className="text-sm text-soft">{subjects.join(", ")}</p>
                    </div>
                    <input type="hidden" name="faculty" value={name} />
                    <input name="faculty_email" type="email" placeholder="name@hkbk.edu.in" aria-label={`Email of ${name}`} className="field" />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {students.length > 0 && (
            <section className="panel mt-6">
              <h2>Students</h2>
              <ul className="mt-3 border-t border-ink">
                {students.map(({ usn, name }) => (
                  <li key={usn} className="grid gap-x-4 gap-y-2 border-b border-rule py-3 sm:grid-cols-[1.2fr_1fr_1.5fr] sm:items-center">
                    <p className="font-medium">{name}</p>
                    <input type="hidden" name="key" value={usn} />
                    <input type="hidden" name="student" value={name} />
                    <input name="usn" placeholder="USN" autoCapitalize="characters" aria-label={`USN of ${name}`} className="field font-mono" />
                    <input name="email" type="email" placeholder="name@hkbk.edu.in" aria-label={`Email of ${name}`} className="field" />
                  </li>
                ))}
              </ul>
            </section>
          )}
          <button className="btn mt-6">Save details</button>
        </ActionForm>
      )}
    </>
  );
}
