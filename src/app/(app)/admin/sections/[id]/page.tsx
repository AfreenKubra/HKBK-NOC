import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, FormMessage } from "@/components/action-form";
import { unwrap, UserError, type ActionState } from "@/lib/action";
import { requireRole } from "@/lib/auth";
import { facultyToContact } from "@/lib/contacts";
import { readStatement, type Section } from "@/lib/roster";
import { SheetError } from "@/lib/sheets/client";
import { nameKey, type Statement } from "@/lib/sheets/parse";
import { createServiceClient } from "@/lib/supabase/service";
import { progress } from "../../progress";
import { importStudents, saveFaculty, saveStudents } from "./actions";

export const metadata: Metadata = { title: "Emails and USNs" };
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** The sheet can be unshared or rearranged after it was registered, so say what is wrong instead of failing. */
async function load(section: Section): Promise<Statement | ActionState> {
  try {
    return await readStatement(section);
  } catch (error) {
    if (error instanceof UserError) return { ok: false, message: error.message, details: error.details };
    if (error instanceof SheetError) return { ok: false, message: error.message };
    throw error;
  }
}

export default async function SectionPage({ params }: PageProps<"/admin/sections/[id]">) {
  await requireRole("admin");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const section = unwrap(await createServiceClient().from("sections").select().eq("id", id).maybeSingle()) as Section | null;
  if (!section) notFound();
  const statement = await load(section);

  const title = (
    <div>
      <Link href="/admin" className="link text-sm">Back to sections</Link>
      <h1 className="mt-2">
        {section.department} semester {section.semester}, section {section.name}
      </h1>
      {statement && "students" in statement && <p className="mt-1 text-soft">{progress(statement, section.contacts)}</p>}
    </div>
  );
  if (!statement || !("students" in statement)) {
    return (
      <>
        {title}
        <section className="panel">
          <FormMessage state={statement} />
        </section>
      </>
    );
  }

  const { faculty, students } = section.contacts;
  return (
    <>
      {title}
      <section className="panel">
        <h2>1. Teachers</h2>
        <p className="mt-1 text-sm text-soft">
          The names come from the attendance sheet. Add each person&apos;s @hkbk.edu.in email, so the app knows who approves.
        </p>
        <ActionForm action={saveFaculty} resetOnSuccess={false} className="mt-4">
          <input type="hidden" name="id" value={section.id} />
          <ul className="border-t border-ink">
            {facultyToContact(statement).map(({ key, label, subjects }) => (
              <li key={key} className="grid gap-x-6 gap-y-2 border-b border-rule py-3 sm:grid-cols-2 sm:items-center">
                <label htmlFor={`faculty-${key}`}>
                  <span className="font-medium">{label}</span>
                  <span className="block text-sm text-soft">
                    {subjects.length === 1 && subjects[0] === label ? "No teacher is named in the sheet" : subjects.join(", ")}
                  </span>
                </label>
                <input type="hidden" name="key" value={key} />
                <input id={`faculty-${key}`} name="email" type="email" defaultValue={faculty[key]} placeholder="name@hkbk.edu.in" className="field" />
              </li>
            ))}
          </ul>
          <button className="btn mt-4">Save teachers</button>
        </ActionForm>
      </section>

      <section className="panel">
        <h2>2. Students</h2>
        <p className="mt-1 text-sm text-soft">
          A student can apply once their row is full. You can fill in a few now and the rest later.
        </p>
        <details className="mt-4">
          <summary className="link cursor-pointer">Paste many at once from a spreadsheet</summary>
          <ActionForm action={importStudents} className="mt-3 max-w-2xl">
            <input type="hidden" name="id" value={section.id} />
            <label htmlFor="rows" className="label">Copy four columns in this order: name, USN, email, mentor email</label>
            <textarea id="rows" name="rows" rows={6} required spellCheck={false} className="field font-mono" />
            <button className="btn mt-3">Add pasted rows</button>
          </ActionForm>
        </details>
        <ActionForm action={saveStudents} resetOnSuccess={false} className="mt-5">
          <input type="hidden" name="id" value={section.id} />
          <div className="max-w-sm">
            <label htmlFor="shared_mentor" className="label">Mentor for every row whose mentor is empty (optional)</label>
            <input id="shared_mentor" name="shared_mentor" type="email" placeholder="name@hkbk.edu.in" className="field" />
          </div>
          {/* Each box is keyed by its saved value, so a paste or a shared mentor shows up in it. */}
          <ul className="mt-5 border-t border-ink">
            {statement.students.map(({ name, attendance }) => {
              const key = nameKey(name);
              const row = students[key];
              return (
                <li key={key} className="grid gap-x-3 gap-y-2 border-b border-rule py-3 lg:grid-cols-[12rem_9rem_1fr_1fr] lg:items-center">
                  <p>
                    <span className="font-medium">{name}</span>
                    <span className="block text-sm text-soft">{attendance === null ? "No Final Attendance" : `${attendance}%`}</span>
                  </p>
                  <input type="hidden" name="key" value={key} />
                  <input key={`usn ${row?.usn}`} name="usn" defaultValue={row?.usn} aria-label={`USN of ${name}`} placeholder="USN" className="field font-mono" />
                  <input key={`email ${row?.email}`} name="email" type="email" defaultValue={row?.email} aria-label={`Email of ${name}`} placeholder="Student email" className="field" />
                  <input key={`mentor ${row?.mentorEmail}`} name="mentor" type="email" defaultValue={row?.mentorEmail} aria-label={`Mentor of ${name}`} placeholder="Mentor email" className="field" />
                </li>
              );
            })}
          </ul>
          <button className="btn mt-4">Save students</button>
        </ActionForm>
      </section>
    </>
  );
}
