import type { Metadata } from "next";
import Link from "next/link";
import { Bar } from "@/components/motion";
import { Page } from "@/components/page";
import { unwrap } from "@/lib/action";
import { requireRole } from "@/lib/auth";
import { sectionName, type Allotment, type Section } from "@/lib/college";
import { plural } from "@/lib/format";
import { createServiceClient } from "@/lib/supabase/service";

export const metadata: Metadata = { title: "Attendance" };

export default async function TeachPage() {
  const user = await requireRole("staff", "hod");
  const service = createServiceClient();
  let subjectQuery = service.from("allotment_progress").select().order("department").order("semester").order("section_name").order("code");
  let classQuery = service.from("sections").select().order("department").order("semester").order("name");
  // An admin can stand in for any teacher, so they see everyone's.
  if (user.role !== "admin") {
    subjectQuery = subjectQuery.eq("faculty_email", user.email);
    // An HOD sees every class in the department.
    classQuery = user.role === "hod" ? classQuery.eq("department", user.department) : classQuery.eq("class_teacher_email", user.email);
  }
  const [subjectRows, classRows] = await Promise.all([subjectQuery, classQuery]);
  const subjects: Allotment[] = unwrap(subjectRows) ?? [];
  const classes: Section[] = unwrap(classRows) ?? [];

  return (
    <Page
      title="Attendance"
      lead="A student can apply for a NOC once every subject has their attendance."
    >
      <section className="sheet">
        <h2>{user.role === "admin" ? "All subjects" : "Your subjects"}</h2>
        {subjects.length === 0 && (
          <p className="mt-2">
            No subject is allotted to you yet.{" "}
            {user.role === "staff" ? (
              "The admin or your HOD does that."
            ) : (
              <>
                You can choose teachers under <Link href="/admin" className="link">Sections</Link>.
              </>
            )}
          </p>
        )}
        <ul className="mt-3 border-t border-rule">
          {subjects.map((subject) => (
            <li key={subject.id} className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b border-rule py-4">
              <div className="min-w-60 flex-1">
                <p className="text-lg leading-snug font-medium">
                  {subject.name}, {subject.department} {subject.semester}{subject.section_name}
                </p>
                <p className="text-soft">
                  <span className="text-[0.9375rem]">{subject.code}</span>, entered for {subject.entered} of {plural(subject.students, "student")}
                  {user.role === "admin" && `, ${subject.faculty_name ?? subject.faculty_email ?? "no teacher yet"}`}
                </p>
                <div aria-hidden="true" className="mt-3 h-[3px] max-w-md bg-rule">
                  <Bar
                    percent={subject.students > 0 ? (100 * subject.entered) / subject.students : 0}
                    className={subject.entered < subject.students ? "bg-wait" : "bg-pass"}
                  />
                </div>
              </div>
              <Link href={`/teach/${subject.id}`} className={subject.entered < subject.students ? "btn" : "btn btn-quiet"}>
                {subject.entered < subject.students ? "Enter attendance" : "Change"}
              </Link>
            </li>
          ))}
        </ul>
      </section>
      {classes.length > 0 && (
        <section className="sheet">
          <h2>{user.role === "admin" ? "All classes" : user.role === "hod" ? "Classes in your department" : "Your class"}</h2>
          <ul className="mt-3 border-t border-rule">
            {classes.map((section) => (
              <li key={section.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-rule py-3">
                <p className="text-lg font-medium">{sectionName(section)}</p>
                <Link href={`/teach/class/${section.id}`} className="btn btn-quiet">{user.role === "hod" && section.class_teacher_email !== user.email ? "See totals" : "See totals and add credit"}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}
