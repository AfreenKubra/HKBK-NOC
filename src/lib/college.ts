import "server-only";
import { unwrap } from "./action";
import { createServiceClient } from "./supabase/service";

export interface Section {
  id: string;
  department: string;
  semester: number;
  name: string;
  class_teacher_email: string | null;
}
export interface StaffMember {
  email: string;
  name: string | null;
}
/** A row of the student_attendance view: one student's subjects this semester. */
export interface StudentAttendance {
  usn: string;
  name: string;
  average: number | null;
  medical: number;
  sports: number;
  events: number;
  final: number | null;
  missing: string[];
  subjects: {
    code: string;
    name: string;
    percent: number | null;
    held: number | null;
    attended: number | null;
    hold_reason: string | null;
    faculty_name: string | null;
  }[];
}
/** A row of the allotment_progress view: one subject taught to one section. */
export interface Allotment {
  id: string;
  faculty_email: string | null;
  faculty_name: string | null;
  code: string;
  name: string;
  elective: boolean;
  department: string;
  semester: number;
  section_name: string;
  students: number;
  entered: number;
}

export const sectionName = (s: Pick<Section, "department" | "semester" | "name">) => `${s.department} ${s.semester}${s.name}`;

/** Every section, or one department's. */
export async function loadSections(department: string | null = null): Promise<Section[]> {
  let query = createServiceClient().from("sections").select().order("department").order("semester").order("name");
  if (department) query = query.eq("department", department);
  return unwrap(await query) ?? [];
}

/** Everyone who may approve a NOC, for choosing teachers and mentors. */
export async function loadApprovers(): Promise<StaffMember[]> {
  const rows: StaffMember[] =
    unwrap(await createServiceClient().from("staff_roles").select("email, name").in("role", ["staff", "hod", "admin"])) ?? [];
  return rows.sort((a, b) => (a.name ?? a.email).localeCompare(b.name ?? b.email));
}

/** Links the account to the USN the student list has for its email. Returns null if there is none. */
export async function linkStudent(userId: string): Promise<string | null> {
  return unwrap(await createServiceClient().rpc("link_student", { p_student: userId }));
}

export async function loadStudentAttendance(usn: string): Promise<StudentAttendance | null> {
  return unwrap(await createServiceClient().from("student_attendance").select().eq("usn", usn).maybeSingle());
}
