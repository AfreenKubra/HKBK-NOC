# HKBK NOC

Online No Objection Certificates for HKBK College of Engineering. Students apply, the app checks fees and attendance,
staff approve in order, and the student downloads a NOC with a signed QR code to collect the hall ticket.

Next.js 16 on Vercel, Supabase (Postgres, sign-in, files), Google Sheets for attendance, Gemini for the student assistant.

## How a request moves

1. **Apply**: the app reads the section sheet live and checks fees. Unpaid fees, or attendance below the condonation
   minimum, make the request *ineligible*. The student can check again while the window is open.
2. **Condonation**, only below 75%: the student uploads a document, then the class teacher and the HOD decide.
3. **Subject teachers** (in any order), **class teacher**, **mentor**, **HOD**.
4. The student downloads the NOC. The exam section scans it and records the hall ticket.

A hold returns the request to the student and then to the same approver. A reject closes it for that exam cycle.

## Where things are

| Path | What |
| --- | --- |
| `supabase/migrations/…_schema.sql` | Tables, constraints, row-level security |
| `supabase/migrations/…_transitions.sql` | Every status change, as locked database functions that also write the audit log |
| `supabase/migrations/…_admin_all_roles.sql` | Lets admins do every role's work |
| `src/lib/sheets/parse.ts` | Reading and checking a section sheet |
| `src/lib/agent/` | The assistant: tools, redaction, prompt |
| `src/app/(app)/` | One folder per role's pages |
| `src/app/globals.css` | Colours, controls and all motion. Pink means the reader has to act. Motion is off under reduced motion |
| `src/components/slip.tsx` | The certificate that fills with stamps |

Differences from the original plan:

- `settings` holds the attendance rules, `staff_roles` holds roles by email (so staff can be set up before they first
  sign in), and `chat_usage` counts assistant messages.
- Subject teacher, class teacher and mentor share one role, `staff`, because one person is often all three. What they can
  approve comes from the section sheet.
- An admin can do every role's work, including deciding in place of any approver. The stage order still applies, and the
  certificate, the student's page and the audit log all say when an admin decided.
- An approver named in a sheet must already be registered staff. Registering or re-checking a sheet as admin does that, so
  editing a sheet alone never gives anyone approval rights.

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

1. **Sign-in**: create an OAuth client (Web application) with the redirect address Supabase shows on its Google provider
   page, and put the client ID and secret there. On the consent screen, choose *Internal* if the project belongs to the
   college's Google Workspace. If it does not, choose *External* and publish it, because an app in *Testing* only admits
   test users you list by hand. Publishing needs a home page and a privacy policy on the Branding page: use
   `https://<your-app>/login` and `https://<your-app>/privacy`.
2. **Sheets**: enable the Google Sheets API, create a service account and download a JSON key.
3. Share each section sheet with the service account's email, as Viewer.

### 3. Section sheets

Each section needs two Google Sheets, both shared as Viewer with the service account.

**Attendance sheet.** The department's own statement of attendance, used as it is. The app reads its first tab: each
student's name and **Final Attendance**, and the subjects, labs, codes and faculty names from the table below the students.
It finds everything by its heading. A lab that shares its theory paper's code is approved separately, as `CODE-LAB`. When
the next statement comes out, paste its address beside the section and press **Check again**.

**Contacts sheet.** What the attendance sheet does not hold. The first row of each tab holds these headers, in any order:

| Tab | Columns |
| --- | --- |
| Students | Name, USN, Email, Mentor email |
| Faculty | Name, Email. One row for each faculty name, and one named `Class teacher` |
| Electives (optional) | USN, Subject code |

Names link the two sheets. Case, dots and spacing do not matter, but spelling does. Where the attendance sheet names no
faculty for a subject, add a row to Faculty with the subject's name instead. A subject counts as an elective once its code
appears in the Electives tab. **An elective that nobody is listed for is treated as a core subject, and its teacher is
asked for every student.**

### 4. Vercel

Import the repository and set the variables in [.env.example](.env.example). `node scripts/make-env.mjs` prepares the
required ones for pasting; its first lines say how to run it. Then deploy. `vercel.json` runs the app in Mumbai and calls
`/api/cron` once a day, which keeps Supabase awake and retries unsent emails.

### 5. In the app

Admin: add the HOD, accounts and exam section under **Roles**, then register each section. Accounts: mark fees. Exam
section: open a window.

## Know before launch

- **Email volume.** A student gets about six emails per NOC, so one section of 60 is around 360. Resend's free plan stops at
  [100 a day](https://resend.com/docs/knowledge-base/account-quotas-and-limits). A college Google Workspace account sends
  [2,000 a day](https://knowledge.workspace.google.com/admin/gmail/gmail-sending-limits-in-google-workspace) over
  `smtp.gmail.com` with an app password. Every update also shows in the app, and unsent emails are retried up to five times.
- **Assistant and age.** The [Gemini API terms](https://ai.google.dev/gemini-api/terms) do not allow use in apps likely to
  be used by under-18s, which can include first-year students. Leave `GEMINI_API_KEY` empty to run without it.
- **Fees carry over.** "Cleared" stays until accounts change it. Mark students as due again before each new cycle.
- **Approvers are fixed when a student applies.** Correcting an email in the sheet later does not move a request that is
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
