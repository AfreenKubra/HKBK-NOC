import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createServiceClient } from "./supabase/service";
import { createUserClient } from "./supabase/server";
import type { Role } from "./types";
import { isCollegeEmail, normalizeEmail } from "./usn";

export interface User {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  department: string | null;
  usn: string | null;
}

/** Google is the only sign-in this app trusts to prove who owns a college address. */
export function isTrustedIdentity(email: unknown, appMetadata: { providers?: unknown } | undefined): email is string {
  return (
    typeof email === "string" &&
    isCollegeEmail(email) &&
    Array.isArray(appMetadata?.providers) &&
    appMetadata.providers.includes("google")
  );
}

/** The signed-in person with their current role, or null. Read once per request. */
export const currentUser = cache(async (): Promise<User | null> => {
  const supabase = await createUserClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims || !isTrustedIdentity(claims.email, claims.app_metadata)) return null;
  const email = normalizeEmail(claims.email);

  const service = createServiceClient();
  const [profile, staffRole] = await Promise.all([
    service.from("profiles").select("id, full_name, usn").eq("id", claims.sub).maybeSingle(),
    service.from("staff_roles").select("role, department").eq("email", email).maybeSingle(),
  ]);
  if (profile.error) throw profile.error;
  if (staffRole.error) throw staffRole.error;
  if (!profile.data) return null;
  return {
    id: profile.data.id,
    email,
    name: profile.data.full_name,
    role: staffRole.data?.role ?? "student",
    department: staffRole.data?.department ?? null,
    usn: profile.data.usn,
  };
});

export const HOME: Record<Role, string> = {
  student: "/student",
  staff: "/inbox",
  hod: "/inbox",
  accounts: "/accounts",
  exam: "/exam",
  admin: "/admin",
};

/** The one department this person manages, or null for an admin, who manages them all. */
export function managedDepartment(user: User): string | null {
  if (user.role === "admin") return null;
  if (user.role !== "hod" || !user.department) throw new Error(`${user.email} manages no department`);
  return user.department;
}

/** Fills in and locks a form's department box for an HOD. The actions check it again. */
export function departmentField(user: User) {
  const department = managedDepartment(user);
  return department ? { defaultValue: department, readOnly: true } : {};
}

/** Guards pages and actions. Admins may open everything; anyone else without one of the roles is sent to their own page. */
export async function requireRole(...roles: Role[]): Promise<User> {
  const user = await currentUser();
  if (!user) redirect("/login?error=session");
  if (user.role !== "admin" && !roles.includes(user.role)) redirect(HOME[user.role]);
  return user;
}
