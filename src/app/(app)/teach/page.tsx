import type { Metadata } from "next";
import Link from "next/link";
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
    <>
      <div>
        <h1>Attendance</h1>
        <p className="mt-1 text-soft">A student can apply for a NOC once every subject has their attendance.</p>
      </div>
      <section className="panel">
        <h2>{user.role === "admin" ? "All subjects" : "Your subjects"}</h2>
        {subjects.length === 0 && <p className="mt-2">No subject is allotted to you yet. The admin does that.</p>}
        <ul className="mt-3 border-t border-ink">
          {subjects.map((subject) => (
            <li key={subject.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-rule py-3">
              <div>
                <p className="font-medium">
                  {subject.name}, {subject.department} {subject.semester}{subject.section_name}
                </p>
                <p className="text-sm text-soft">
                  <span className="font-mono">{subject.code}</span>, entered for {subject.entered} of {plural(subject.students, "student")}
                  {user.role === "admin" && `, ${subject.faculty_name ?? subject.faculty_email ?? "no teacher yet"}`}
                </p>
              </div>
              <Link href={`/teach/${subject.id}`} className={subject.entered < subject.students ? "btn" : "btn btn-quiet"}>
                {subject.entered < subject.students ? "Enter attendance" : "Change"}
              </Link>
            </li>
          ))}
        </ul>
      </section>
      {classes.length > 0 && (
        <section className="panel">
          <h2>{user.role === "admin" ? "All classes" : user.role === "hod" ? "Classes in your department" : "Your class"}</h2>
          <ul className="mt-3 border-t border-ink">
            {classes.map((section) => (
              <li key={section.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-rule py-3">
                <p className="font-medium">{sectionName(section)}</p>
                <Link href={`/teach/class/${section.id}`} className="btn btn-quiet">{user.role === "hod" && section.class_teacher_email !== user.email ? "See totals" : "See totals and add credit"}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
