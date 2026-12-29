import type { Metadata } from "next";
import Link from "next/link";
import { signIn } from "./actions";
import { Sample } from "./sample";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  domain: "Use your college Google account. Only addresses ending in @hkbk.edu.in can sign in.",
  session: "Your session has ended. Sign in again.",
  failed: "Google sign-in did not finish. Try again.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { error, next } = await searchParams;
  return (
    <main className="grid min-h-dvh lg:grid-cols-2">
      <div className="flex flex-col px-5 py-6 sm:px-12 lg:px-16 lg:py-10">
        <p className="font-serif text-2xl">HKBK NOC</p>
        <div className="my-auto py-14">
          <h1 className="max-w-xl lg:text-[clamp(3.25rem,5.6vw,6.5rem)]">Your exam NOC, signed online</h1>
          <p className="mt-7 max-w-md text-lg text-soft">
            HKBK College of Engineering. Students apply for the No Objection Certificate here, and staff approve it.
          </p>
          {typeof error === "string" && ERRORS[error] && (
            <p role="alert" className="mt-7 max-w-md border border-stop px-5 py-4 text-stop">
              {ERRORS[error]}
            </p>
          )}
          <form action={signIn} className="mt-10">
            <input type="hidden" name="next" value={typeof next === "string" ? next : ""} />
            <button className="btn min-h-14 w-full px-8 text-base sm:w-auto">Sign in with your college Google account</button>
          </form>
        </div>
        <p>
          <Link href="/privacy" className="link inline-flex min-h-11 items-center text-sm">
            How your information is used
          </Link>
        </p>
      </div>
      <div className="on-colour grid place-items-center bg-bottle px-5 py-14 text-white sm:px-12">
        <Sample />
      </div>
    </main>
  );
}
