import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-12">
      <div className="panel space-y-6">
        <div>
          <h1>Privacy</h1>
          <p className="mt-2 text-soft">
            How the Online NOC app of HKBK College of Engineering handles your information. Last updated 22 December 2026.
          </p>
        </div>

        <section className="space-y-2">
          <h2>What the app holds</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>From Google, when you sign in: your name and college email address. The app never sees your password.</li>
            <li>
              From your department: your name, USN, college email address, section, attendance in each subject, any credit for
              medical leave, sports or events, reasons a teacher gives for holding your NOC, and who your teachers and
              mentor are. These are kept before you apply.
            </li>
            <li>From the accounts section: whether your fees are cleared.</li>
            <li>From you: replies to approvers and any document you upload to request condonation.</li>
            <li>A record of each step of your application, who took it and when.</li>
          </ul>
        </section>

        <section className="space-y-2">
          <h2>What it is used for</h2>
          <p>
            Only to decide your NOC application, issue the certificate and hall ticket, and tell you about progress. It is
            not sold or used for advertising.
          </p>
        </section>

        <section className="space-y-2">
          <h2>Who can see it</h2>
          <p>
            You, your subject teachers and class teacher for their part of your attendance, the staff who approve your application, your HOD, the accounts and exam sections for their part of the
            work, and the app&apos;s administrators. Administrators can open every application, including condonation
            documents, and can act in place of any approver. The app records when they do.
          </p>
        </section>

        <section className="space-y-2">
          <h2>Where it is kept</h2>
          <p>
            In a Supabase database in Mumbai. The app runs on Vercel.
            {process.env.GEMINI_API_KEY &&
              " Questions you ask the assistant are answered by Google Gemini, which may use them to improve its products. The app removes names, USNs, email addresses and phone numbers it recognises first, so do not type anything private."}
          </p>
          <p>Records stay until the college deletes them. The app does not delete them automatically.</p>
        </section>

        <section className="space-y-2">
          <h2>Questions and corrections</h2>
          <p>
            To see, correct or delete your information, contact the college&apos;s exam section. If your attendance or USN
            is wrong, ask your class teacher to have it corrected.
          </p>
        </section>

        <Link href="/login" className="link inline-block">
          Go to sign in
        </Link>
      </div>
    </main>
  );
}
