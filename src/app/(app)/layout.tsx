import Link from "next/link";
import { redirect } from "next/navigation";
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
      <header className="border-b border-rule bg-sheet">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
          <Link href="/" className="font-semibold">
            HKBK NOC
          </Link>
          <nav aria-label="Main" className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
            {NAV[user.role].map(({ href, label }) => (
              <Link key={href} href={href} className="underline-offset-4 hover:underline">
                {label}
              </Link>
            ))}
          </nav>
          <form action="/auth/signout" method="post" className="ml-auto flex items-center gap-3 text-sm">
            <span className="hidden text-soft sm:inline">{user.email}</span>
            <button className="link cursor-pointer">Sign out</button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">{children}</main>
    </>
  );
}
