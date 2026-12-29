# HKBK NOC

Online No Objection Certificates for HKBK College of Engineering. Students apply, the app checks fees and attendance,
staff approve in order, and the student downloads a NOC with a signed QR code to collect the hall ticket.

Next.js 16 on Vercel, Supabase (Postgres, sign-in, files), Gemini for the student assistant.

## How a request moves

1. **Apply**: the app checks fees and the attendance the teachers entered. Unpaid fees, or attendance below the condonation
   minimum, make the request *ineligible*. The student can check again while the window is open.
2. **Condonation**, only below 75%: the student uploads a document, then either the class teacher or the HOD approves.
3. **Subject teachers** (in any order), **class teacher**, **mentor**, **HOD**.
4. The student downloads the NOC. The exam section scans it and records the hall ticket.

A hold returns the request to the student and then to the same approver. A reject closes it for that exam cycle.

## Where things are

| Path | What |
| --- | --- |
| `supabase/migrations/…_schema.sql` | Tables, constraints, row-level security |
| `supabase/migrations/…_transitions.sql` | Every status change, as locked database functions that also write the audit log |
| `supabase/migrations/…_admin_all_roles.sql` | Lets admins do every role's work |
| `supabase/migrations/…_college_database.sql` | Students, subjects, allotments, attendance and how the final figure is worked out |
| `src/lib/import.ts`, `src/lib/attendance.ts` | Reading and checking pasted lists and the attendance form |
| `src/lib/agent/` | The assistant: tools, redaction, prompt |
| `src/app/(app)/` | One folder per role's pages |
| `src/app/globals.css` | Colours, controls and all motion. Pink means the reader has to act. Motion is off under reduced motion |
| `src/components/certificate.tsx` | The certificate, engraved one band at a time as people sign |
| `src/components/motion.tsx` | Shared movement, made with [Motion](https://motion.dev) (Framer Motion) |

Differences from the original plan:

- `settings` holds the attendance rules, `staff_roles` holds roles by email (so staff can be set up before they first
  sign in), and `chat_usage` counts assistant messages.
- Subject teacher, class teacher and mentor share one role, `staff`, because one person is often all three. What they can
  approve comes from the subjects, section and students they are given.
- An admin can do every role's work, including deciding in place of any approver. The stage order still applies, and the
  certificate, the student's page and the audit log all say when an admin decided.
- Students, subjects and attendance are entered in the app instead of being read from Google Sheets.
- A teacher can hold a NOC before the student applies, and can release their own hold without waiting for a reply.

## Set up

### 1. Supabase

1. Create the tables, from this folder: `npx supabase link --project-ref <ref>` then `npx supabase db push`.
2. **Authentication > Sign In / Providers**: turn **Google** on and **Email** off.
3. **Authentication > URL Configuration**: set the Site URL to the app's address and add
   `https://<your-app>/auth/callback**` to the redirect URLs.
4. Make yourself the first admin, in the SQL editor:
   ```sql
   insert into public.staff_roles (email, role, assigned_by) values ('you@hkbk.edu.in', 'admin', 'setup');
   ```

### 2. Google Cloud

Create an OAuth client (Web application) with the redirect address Supabase shows on its Google provider page, and put the
client ID and secret there. On the consent screen, choose *Internal* if the project belongs to the college's Google
Workspace. If it does not, choose *External* and publish it, because an app in *Testing* only admits test users you list by
hand. Publishing needs a home page and a privacy policy on the Branding page: use `https://<your-app>/login` and
`https://<your-app>/privacy`.

### 3. The college's data

Everything is kept in the app. An admin sets up a semester in this order, and the lists can be pasted from a spreadsheet:

The admin does this for any department, and an HOD for their own.

1. **Staff**: name and email of each teacher. The HOD, accounts and exam section get their role on the same page.
2. **Students**: USN, name, email, semester, section and mentor email, for all four years. New sections are created.
3. **Subjects**: code and name for each semester, with labs as subjects of their own.
4. **Sections**: choose the class teacher and who teaches each subject.

Teachers then enter classes held and attended under **Attendance**, and can hold a student's NOC there before the student
applies. The class teacher adds credit for medical leave, sports and events. **Final attendance** follows the department's
own statement: the average of the subjects is rounded up to a whole percentage, and credit is added as
percentage points. So 74.5% counts as 75%.

A section can also be loaded from an attendance statement that has names but no USNs or emails (an SQL insert, there is no
page for it). Its students are kept under `PENDING-…`, with the average the statement prints, and its teachers by name, until **Add missing details** beside the
section, or pasting the full student list, fills in the rest.

A student cannot apply until every subject of their semester has a teacher and their attendance. For the next semester, move
students to their new section under **Students**; attendance and credit start again.

### 4. Vercel

Import the repository and set the variables in [.env.example](.env.example). `node scripts/make-env.mjs` prepares the
required ones for pasting; its first lines say how to run it. Then deploy. `vercel.json` runs the app in Mumbai and calls
`/api/cron` once a day, which keeps Supabase awake and retries unsent emails.

## Know before launch

- **Email volume.** A student gets about six emails per NOC, so one section of 60 is around 360. Resend's free plan stops at
  [100 a day](https://resend.com/docs/knowledge-base/account-quotas-and-limits). A college Google Workspace account sends
  [2,000 a day](https://knowledge.workspace.google.com/admin/gmail/gmail-sending-limits-in-google-workspace) over
  `smtp.gmail.com` with an app password. Every update also shows in the app, and unsent emails are retried up to five times.
- **Assistant and age.** The [Gemini API terms](https://ai.google.dev/gemini-api/terms) do not allow use in apps likely to
  be used by under-18s, which can include first-year students. Leave `GEMINI_API_KEY` empty to run without it.
- **Fees carry over.** "Cleared" stays until accounts change it. Mark students as due again before each new cycle.
- **Approvers are fixed when a student applies.** Correcting an email later does not move a request that is
  already waiting.

## Develop

```sh
npm install
cp .env.example .env.local   # fill in
npm run dev
npm run lint && npm run typecheck && npm test
```

The database tests need Docker. They refuse to run against anything but a local database:

```sh
npx supabase start
export TEST_SUPABASE_PUBLISHABLE_KEY=…   # both from: npx supabase status
export TEST_SUPABASE_SECRET_KEY=…
npm run test:db
```
