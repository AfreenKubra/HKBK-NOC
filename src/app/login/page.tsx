import type { Metadata } from "next";
import Link from "next/link";
import { signIn } from "./actions";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  domain: "Use your college Google account. Only addresses ending in @hkbk.edu.in can sign in.",
  session: "Your session has ended. Sign in again.",
  failed: "Google sign-in did not finish. Try again.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { error, next } = await searchParams;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-12">
      <div className="panel">
        <h1>Online NOC</h1>
        <p className="mt-2 text-soft">
          HKBK College of Engineering. Students apply for the No Objection Certificate here, and staff approve it.
        </p>
        {typeof error === "string" && ERRORS[error] && (
          <p role="alert" className="mt-4 text-sm font-medium text-stop">
            {ERRORS[error]}
          </p>
        )}
        <form action={signIn} className="mt-6">
          <input type="hidden" name="next" value={typeof next === "string" ? next : ""} />
          <button className="btn w-full">Sign in with your college Google account</button>
        </form>
        <p className="mt-4 text-sm">
          <Link href="/privacy" className="link">
            How your information is used
          </Link>
        </p>
      </div>
    </main>
  );
}
