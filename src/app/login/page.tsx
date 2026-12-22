import type { Metadata } from "next";
import Link from "next/link";
import { Mark } from "@/components/mark";
import { Qr } from "@/components/qr";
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
    <main className="on-colour min-h-dvh bg-pad text-white">
      <div className="wrap grid min-h-dvh content-center items-center gap-x-16 gap-y-12 py-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div>
          <p className="flex items-center gap-2.5 text-lg font-bold">
            <Mark className="size-6" />
            HKBK NOC
          </p>
          <h1 className="mt-8">Your exam NOC, signed online</h1>
          <p className="mt-4 max-w-md text-lg text-pad-pale">
            HKBK College of Engineering. Students apply for the No Objection Certificate here, and staff approve it.
          </p>
          {typeof error === "string" && ERRORS[error] && (
            <p role="alert" className="mt-6 max-w-md rounded-[10px] bg-copy px-4 py-3 font-medium text-ink">
              {ERRORS[error]}
            </p>
          )}
          <form action={signIn} className="mt-8">
            <input type="hidden" name="next" value={typeof next === "string" ? next : ""} />
            <button className="btn btn-paper min-h-13 w-full px-6 text-lg sm:w-auto">Sign in with your college Google account</button>
          </form>
          <p className="mt-4">
            <Link href="/privacy" className="link inline-flex min-h-11 items-center">
              How your information is used
            </Link>
          </p>
        </div>
        <Sample qr={<Qr value="Sample NOC, not valid" label="Sample QR code" />} />
      </div>
    </main>
  );
}
