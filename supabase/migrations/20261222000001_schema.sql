-- HKBK NOC: tables, enums, constraints and row-level security.
-- State transitions live in the next migration.

create type public.user_role as enum ('student', 'staff', 'hod', 'accounts', 'exam', 'admin');

create type public.request_status as enum (
  'ineligible', 'condonation_pending', 'pending_subject', 'pending_class',
  'pending_mentor', 'pending_hod', 'on_hold', 'rejected', 'approved', 'hall_ticket_issued'
);

-- Declaration order is the approval order; the transition functions compare stages with <.
create type public.approval_stage as enum (
  'condonation_class', 'condonation_hod', 'subject', 'class', 'mentor', 'hod'
);

create type public.approval_decision as enum ('pending', 'approved', 'rejected', 'hold');

-- Single settings row. The thresholds are policy, so an admin edits them in the app.
create table public.settings (
  id boolean primary key default true check (id),
  attendance_threshold numeric(5, 2) not null default 75 check (attendance_threshold between 0 and 100),
  condonation_floor numeric(5, 2) not null default 65,
  updated_by text,
  updated_at timestamptz not null default now(),
  check (condonation_floor between 0 and attendance_threshold)
);
insert into public.settings default values;

create table public.sections (
  id uuid primary key default gen_random_uuid(),
  department text not null check (department = upper(btrim(department)) and department <> ''),
  semester int not null check (semester between 1 and 8),
  name text not null check (btrim(name) <> ''),
  sheet_id text not null,
  sheet_tab text not null default 'Students',
  has_electives boolean not null default false,
  validated_at timestamptz,
  created_at timestamptz not null default now(),
  unique (department, semester, name),
  unique (sheet_id, sheet_tab)
);

-- Roles are keyed by email so staff can be set up before they first sign in.
-- No row here means student. 'staff' covers subject teachers, class teachers and
-- mentors: which of those a person is comes from the approval rows naming them.
create table public.staff_roles (
  email text primary key check (email = lower(btrim(email)) and email like '%@hkbk.edu.in'),
  role public.user_role not null check (role <> 'student'),
  department text,
  assigned_by text not null,
  assigned_at timestamptz not null default now(),
  check (role <> 'hod' or department is not null)
);
create unique index one_hod_per_department on public.staff_roles (department) where role = 'hod';

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique check (email = lower(email) and email like '%@hkbk.edu.in'),
  full_name text,
  section_id uuid references public.sections (id) on delete set null,
  usn text unique,
  created_at timestamptz not null default now()
);

create table public.fee_status (
  usn text primary key check (usn = upper(btrim(usn)) and usn <> ''),
  cleared boolean not null,
  updated_by text not null,
  updated_at timestamptz not null default now()
);

create table public.exam_windows (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  opens_at timestamptz not null,
  closes_at timestamptz not null,
  created_by text not null,
  created_at timestamptz not null default now(),
  check (closes_at > opens_at),
  -- At most one window is open at any moment, so "the open window" is unambiguous.
  exclude using gist (tstzrange(opens_at, closes_at) with &&)
);

create sequence public.noc_number_seq;

create table public.noc_requests (
  id uuid primary key default gen_random_uuid(),
  noc_number text unique,
  student_id uuid not null references public.profiles (id),
  window_id uuid not null references public.exam_windows (id),
  section_id uuid references public.sections (id) on delete set null,
  status public.request_status not null,
  -- Snapshot taken when the student applies.
  student_name text not null,
  usn text not null,
  department text not null,
  semester int not null,
  section_name text not null,
  attendance_pct numeric(5, 2) not null check (attendance_pct between 0 and 100),
  attendance_threshold numeric(5, 2) not null,
  condonation_floor numeric(5, 2) not null,
  fees_cleared boolean not null,
  condonation_doc_path text,
  created_at timestamptz not null default now(),
  issued_at timestamptz,
  hall_ticket_issued_at timestamptz,
  hall_ticket_issued_by text,
  unique (student_id, window_id),
  -- The student's account can change; the USN cannot apply twice either.
  unique (usn, window_id),
  check ((status in ('approved', 'hall_ticket_issued')) = (noc_number is not null and issued_at is not null)),
  check ((status = 'hall_ticket_issued') = (hall_ticket_issued_at is not null and hall_ticket_issued_by is not null))
);
create index on public.noc_requests (department, status);

create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.noc_requests (id) on delete cascade,
  stage public.approval_stage not null,
  subject_code text,
  subject_name text,
  approver_name text,
  approver_email text not null check (approver_email = lower(btrim(approver_email)) and approver_email <> ''),
  decision public.approval_decision not null default 'pending',
  reason text,
  student_response text,
  decided_at timestamptz,
  unique nulls not distinct (request_id, stage, subject_code, approver_email),
  check ((stage = 'subject') = (subject_code is not null)),
  check (decision not in ('rejected', 'hold') or btrim(coalesce(reason, '')) <> '')
);
create index on public.approvals (approver_email, decision);

-- request_id is null for admin actions (roles, sections, fees, windows, settings).
create table public.audit_log (
  id bigint generated always as identity primary key,
  request_id uuid references public.noc_requests (id),
  actor_email text not null,
  action text not null,
  from_status public.request_status,
  to_status public.request_status,
  detail text,
  at timestamptz not null default now()
);
create index on public.audit_log (request_id);
create index on public.audit_log (at desc);

-- Doubles as the email outbox: a row is written in the same transaction as the
-- status change, and the sender sets sent_at once the mail server accepts it.
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_email text not null,
  request_id uuid references public.noc_requests (id) on delete cascade,
  message text not null,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  attempts int not null default 0,
  sent_at timestamptz,
  read_at timestamptz
);
create index on public.notifications (user_email, created_at desc);
create index on public.notifications (created_at) where sent_at is null;

create table public.chat_usage (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  messages int not null default 0,
  primary key (user_id, day)
);

-- Row-level security ---------------------------------------------------------
-- Helpers are security definer so policies on noc_requests and approvals can
-- look at each other without recursing. They sit outside the exposed schema.

create schema private;
grant usage on schema private to authenticated;

create function private.my_email() returns text
language sql stable security definer set search_path = '' as $$
  select email from public.profiles where id = (select auth.uid())
$$;

create function private.my_role() returns public.user_role
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select r.role from public.staff_roles r where r.email = private.my_email()),
    'student'::public.user_role)
$$;

create function private.owns_request(p_request uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.noc_requests
                 where id = p_request and student_id = (select auth.uid()))
$$;

create function private.approves_request(p_request uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.approvals
                 where request_id = p_request and approver_email = private.my_email())
$$;

create function private.is_hod_of(p_department text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff_roles
                 where email = private.my_email() and role = 'hod' and department = p_department)
$$;

create function private.is_hod_of_request(p_request uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.noc_requests
                 where id = p_request and private.is_hod_of(department))
$$;

revoke execute on all functions in schema private from public;
grant execute on all functions in schema private to authenticated;

alter table public.settings enable row level security;
alter table public.sections enable row level security;
alter table public.staff_roles enable row level security;
alter table public.profiles enable row level security;
alter table public.fee_status enable row level security;
alter table public.exam_windows enable row level security;
alter table public.noc_requests enable row level security;
alter table public.approvals enable row level security;
alter table public.audit_log enable row level security;
alter table public.notifications enable row level security;
alter table public.chat_usage enable row level security;

-- Supabase no longer exposes new tables to the Data API by default, and older
-- projects still do. Start from nothing so both end up the same.
revoke all on all tables in schema public from anon, authenticated, service_role;
revoke all on all sequences in schema public from anon, authenticated, service_role;

-- Signed-in users can only ever read. Every write goes through the server.
grant select on public.settings, public.sections, public.staff_roles, public.profiles,
  public.fee_status, public.exam_windows, public.noc_requests, public.approvals,
  public.audit_log, public.notifications to authenticated;

grant select, insert, update, delete on public.settings, public.sections, public.staff_roles,
  public.profiles, public.fee_status, public.exam_windows, public.notifications,
  public.chat_usage to service_role;
-- Requests and approvals change only through the transition functions, and the
-- audit log is append-only, even for the server's own key.
grant select on public.noc_requests, public.approvals, public.audit_log to service_role;
grant insert on public.audit_log to service_role;

create policy "signed-in users read settings" on public.settings for select to authenticated
  using ((select private.my_email()) is not null);
create policy "signed-in users read windows" on public.exam_windows for select to authenticated
  using ((select private.my_email()) is not null);

create policy "admin reads sections" on public.sections for select to authenticated
  using ((select private.my_role()) = 'admin');
create policy "own role or admin" on public.staff_roles for select to authenticated
  using (email = (select private.my_email()) or (select private.my_role()) = 'admin');
create policy "own profile" on public.profiles for select to authenticated
  using (id = (select auth.uid()));

create policy "accounts read fees" on public.fee_status for select to authenticated
  using ((select private.my_role()) = 'accounts');
create policy "student reads own fees" on public.fee_status for select to authenticated
  using (usn = (select p.usn from public.profiles p where p.id = (select auth.uid())));

create policy "student reads own requests" on public.noc_requests for select to authenticated
  using (student_id = (select auth.uid()));
create policy "approver reads assigned requests" on public.noc_requests for select to authenticated
  using ((select private.my_role()) in ('staff', 'hod') and private.approves_request(id));
create policy "hod reads department requests" on public.noc_requests for select to authenticated
  using (private.is_hod_of(department));
create policy "exam section reads issued requests" on public.noc_requests for select to authenticated
  using ((select private.my_role()) = 'exam' and status in ('approved', 'hall_ticket_issued'));

create policy "student reads own approvals" on public.approvals for select to authenticated
  using (private.owns_request(request_id));
create policy "approver reads own approvals" on public.approvals for select to authenticated
  using ((select private.my_role()) in ('staff', 'hod') and approver_email = (select private.my_email()));
create policy "hod reads department approvals" on public.approvals for select to authenticated
  using (private.is_hod_of_request(request_id));

create policy "admin reads audit log" on public.audit_log for select to authenticated
  using ((select private.my_role()) = 'admin');
create policy "own notifications" on public.notifications for select to authenticated
  using (user_email = (select private.my_email()));

-- Medical certificates. Private bucket, no policies: only the server can touch it,
-- after checking who is asking.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('condonation', 'condonation', false, 2097152, array['application/pdf', 'image/jpeg']);
