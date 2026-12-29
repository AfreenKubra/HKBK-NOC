import Link from "next/link";
import { redirect } from "next/navigation";
import { Mark } from "@/components/mark";
import { Nav } from "@/components/nav";
import { Toaster } from "@/components/toaster";
import { currentUser } from "@/lib/auth";
import type { Role } from "@/lib/types";

const NAV: Record<Role, { href: string; label: string }[]> = {
  student: [],
  staff: [
    { href: "/inbox", label: "To approve" },
    { href: "/teach", label: "Attendance" },
  ],
  hod: [
    { href: "/inbox", label: "To approve" },
    { href: "/teach", label: "Attendance" },
    { href: "/department", label: "Requests" },
    { href: "/admin", label: "Sections" },
    { href: "/admin/students", label: "Students" },
    { href: "/admin/subjects", label: "Subjects" },
    { href: "/admin/roles", label: "Staff" },
  ],
  accounts: [],
  exam: [
    { href: "/exam", label: "Windows" },
    { href: "/verify", label: "Verify NOC" },
  ],
  admin: [
    { href: "/admin", label: "Sections" },
    { href: "/admin/students", label: "Students" },
    { href: "/admin/subjects", label: "Subjects" },
    { href: "/admin/roles", label: "Staff" },
    { href: "/teach", label: "Attendance" },
    { href: "/inbox", label: "To approve" },
    { href: "/department", label: "All requests" },
    { href: "/accounts", label: "Fees" },
    { href: "/exam", label: "Windows" },
    { href: "/verify", label: "Verify NOC" },
    { href: "/student", label: "My NOC" },
    { href: "/admin/audit", label: "Audit log" },
  ],
};

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await currentUser();
  if (!user) redirect("/login?error=session");
  return (
    <>
      <header className="on-colour bg-pad text-white" style={{ viewTransitionName: "site-header" }}>
        <div className="wrap flex flex-wrap items-center gap-x-8 pt-2 sm:pt-3">
          <Link href="/" className="inline-flex min-h-11 items-center gap-2.5 text-lg font-bold">
            <Mark className="size-6" />
            HKBK NOC
          </Link>
          <Nav items={NAV[user.role]} />
          <form action="/auth/signout" method="post" className="ml-auto flex items-center gap-4 text-sm">
            <span className="hidden text-pad-pale md:inline">{user.email}</span>
            <button className="link min-h-11 cursor-pointer">Sign out</button>
          </form>
        </div>
      </header>
      <main>{children}</main>
      <Toaster />
    </>
  );
}
