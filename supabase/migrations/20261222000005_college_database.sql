-- Students, subjects, faculty allotments and attendance live in the app itself.
-- This replaces reading each section's Google Sheet. No section was registered
-- before this, so there is nothing to carry over.

alter table public.sections
  drop column sheet_id,
  drop column sheet_tab,
  drop column contacts_sheet_id,
  drop column has_electives,
  drop column validated_at,
  add column class_teacher_email text references public.staff_roles (email) on delete set null;

alter table public.staff_roles add column name text;

-- A student's section now comes from the student list, found by their email.
alter table public.profiles drop column section_id;

create table public.students (
  usn text primary key check (usn = upper(btrim(usn)) and usn <> ''),
  name text not null check (btrim(name) <> ''),
  email text not null unique check (email = lower(btrim(email)) and email like '%@hkbk.edu.in'),
  section_id uuid not null references public.sections (id),
  mentor_email text references public.staff_roles (email) on delete set null
);
create index on public.students (section_id);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  department text not null check (department = upper(btrim(department)) and department <> ''),
  semester int not null check (semester between 1 and 8),
  code text not null check (code = upper(btrim(code)) and code <> ''),
  name text not null check (btrim(name) <> ''),
  elective boolean not null default false,
  unique (department, semester, code)
);

-- Who teaches a subject to a section.
create table public.allotments (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.sections (id) on delete cascade,
  subject_id uuid not null references public.subjects (id) on delete cascade,
  faculty_email text references public.staff_roles (email) on delete set null,
  unique (section_id, subject_id)
);
create index on public.allotments (faculty_email);

-- One row per student per subject. Classes held is per student because lab batches
-- differ. A student who does not take an elective has enrolled = false.
create table public.attendance (
  allotment_id uuid not null references public.allotments (id) on delete cascade,
  usn text not null references public.students (usn) on delete cascade on update cascade,
  held int check (held between 1 and 500),
  attended int check (attended between 0 and held),
  enrolled boolean not null default true,
  hold_reason text check (btrim(hold_reason) <> ''),
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (allotment_id, usn),
  check ((held is null) = (attended is null)),
  check (enrolled or (held is null and hold_reason is null))
);
create index on public.attendance (usn);

-- Percentage points added for medical leave, sports and events. Tied to the section,
-- so they do not follow a student into the next semester.
create table public.attendance_credits (
  usn text not null references public.students (usn) on delete cascade on update cascade,
  section_id uuid not null references public.sections (id) on delete cascade,
  medical numeric(4, 1) not null default 0 check (medical between 0 and 100),
  sports numeric(4, 1) not null default 0 check (sports between 0 and 100),
  events numeric(4, 1) not null default 0 check (events between 0 and 100),
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (usn, section_id)
);

-- Every subject a student takes this semester. A subject without a teacher or without
-- attendance is still listed, so it can stop an application instead of being skipped.
create view public.subject_attendance with (security_invoker = true) as
select s.usn, s.section_id, l.id as allotment_id, j.code, j.name, l.faculty_email, f.name as faculty_name,
  t.held, t.attended, round(100.0 * t.attended / t.held) as percent, t.hold_reason
from public.students s
join public.sections c on c.id = s.section_id
join public.subjects j on j.department = c.department and j.semester = c.semester
left join public.allotments l on l.section_id = c.id and l.subject_id = j.id
left join public.staff_roles f on f.email = l.faculty_email
left join public.attendance t on t.allotment_id = l.id and t.usn = s.usn
where not (j.elective and coalesce(t.enrolled, true) = false);

-- Worked out the way the department's statement of attendance does it: each subject is
-- rounded to a whole percentage, their average is rounded again, and credit is added.
create view public.student_attendance with (security_invoker = true) as
select s.usn, s.name, s.section_id, a.average, a.missing, a.subjects,
  coalesce(c.medical, 0) as medical, coalesce(c.sports, 0) as sports, coalesce(c.events, 0) as events,
  -- least() skips nulls, so without this check no attendance would count as 100%.
  case when a.average is not null then least(100, a.average + coalesce(c.medical + c.sports + c.events, 0)) end as final
from public.students s
left join public.attendance_credits c on c.usn = s.usn and c.section_id = s.section_id
cross join lateral (
  select round(avg(x.percent)) as average,
    coalesce(array_agg(x.name order by x.code) filter (where x.percent is null), '{}') as missing,
    coalesce(jsonb_agg(jsonb_build_object('code', x.code, 'name', x.name, 'percent', x.percent,
      'held', x.held, 'attended', x.attended, 'hold_reason', x.hold_reason,
      'faculty_name', x.faculty_name) order by x.code), '[]') as subjects
  from public.subject_attendance x where x.usn = s.usn
) a;

create view public.allotment_progress with (security_invoker = true) as
select l.id, l.faculty_email, f.name as faculty_name, j.code, j.name, j.elective,
  c.department, c.semester, c.name as section_name,
  count(s.usn) as students,
  count(s.usn) filter (where t.held is not null or t.enrolled = false) as entered
from public.allotments l
join public.subjects j on j.id = l.subject_id
join public.sections c on c.id = l.section_id
left join public.staff_roles f on f.email = l.faculty_email
left join public.students s on s.section_id = c.id
left join public.attendance t on t.allotment_id = l.id and t.usn = s.usn
group by l.id, f.name, j.id, c.id;

create view public.section_progress with (security_invoker = true) as
select c.id,
  (select count(*) from public.students s where s.section_id = c.id) as students,
  (select count(*) from public.students s where s.section_id = c.id and s.mentor_email is null) as without_mentor,
  count(j.id) as subjects,
  count(j.id) filter (where l.faculty_email is null) as without_teacher
from public.sections c
left join public.subjects j on j.department = c.department and j.semester = c.semester
left join public.allotments l on l.section_id = c.id and l.subject_id = j.id
group by c.id;

-- The browser never reads these. The server does, after checking who is asking.
alter table public.students enable row level security;
alter table public.subjects enable row level security;
alter table public.allotments enable row level security;
alter table public.attendance enable row level security;
alter table public.attendance_credits enable row level security;
revoke all on public.students, public.subjects, public.allotments, public.attendance, public.attendance_credits,
  public.subject_attendance, public.student_attendance, public.allotment_progress, public.section_progress
  from anon, authenticated, service_role;
grant select, insert, update, delete on public.students, public.subjects, public.allotments,
  public.attendance, public.attendance_credits to service_role;
grant select on public.subject_attendance, public.student_attendance, public.allotment_progress,
  public.section_progress to service_role;

-- A teacher can hold a NOC before the student applies, so a hold may now sit behind
-- condonation. It only counts once its own stage is reached.
create or replace function private.derive_status(p_request uuid) returns public.request_status
language sql stable set search_path = '' as $$
  with open as (
    select min(stage) filter (where decision <> 'approved') as stage from public.approvals where request_id = p_request
  )
  select case
    when bool_or(a.decision = 'rejected') then 'rejected'
    when bool_or(a.decision = 'hold' and a.stage = open.stage) then 'on_hold'
    else case open.stage
      when 'condonation_class' then 'condonation_pending'
      when 'condonation_hod' then 'condonation_pending'
      when 'subject' then 'pending_subject'
      when 'class' then 'pending_class'
      when 'mentor' then 'pending_mentor'
      when 'hod' then 'pending_hod'
      else 'approved'
    end
  end::public.request_status
  from public.approvals a cross join open where a.request_id = p_request group by open.stage
$$;

-- Gives a signed-in student the USN that the student list holds for their email. The
-- list is the authority, so an account that held the USN before loses it.
create function public.link_student(p_student uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_usn text;
begin
  select s.usn into v_usn from public.students s join public.profiles p on p.email = s.email where p.id = p_student;
  update public.profiles set usn = null where usn = v_usn and id <> p_student;
  update public.profiles set usn = v_usn where id = p_student and usn is distinct from v_usn;
  return v_usn;
end $$;

drop function public.submit_application(uuid, text, numeric, text, text, jsonb);

-- Apply, or check again while nothing has been decided. Everything is read here, in
-- one transaction, so the server passes nothing but who is applying.
create function public.submit_application(p_student uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
  v_student public.students;
  v_section public.sections;
  v_settings public.settings;
  v_attendance public.student_attendance;
  v_window uuid;
  v_request public.noc_requests;
  v_from public.request_status;
  v_to public.request_status;
  v_fees boolean;
  v_hod text;
  v_missing text;
begin
  perform public.link_student(p_student);
  select email into v_email from public.profiles where id = p_student;
  select * into v_student from public.students where email = v_email;
  if not found then
    perform private.fail(format('%s is not in the student list. Ask your class teacher to have the admin add it.', v_email));
  end if;
  select * into v_section from public.sections where id = v_student.section_id;
  select * into v_settings from public.settings;

  select id into v_window from public.exam_windows where now() >= opens_at and now() < closes_at;
  if v_window is null then
    perform private.fail('No application window is open right now.');
  end if;

  select * into v_attendance from public.student_attendance where usn = v_student.usn;
  if v_attendance.subjects = '[]' then
    perform private.fail('No subjects are set up for your semester yet. Ask your class teacher.');
  end if;
  select string_agg(name, ', ' order by code) into v_missing
    from public.subject_attendance where usn = v_student.usn and faculty_email is null;
  if v_missing is not null then
    perform private.fail(format('No teacher is allotted yet for: %s. Ask your class teacher.', v_missing));
  end if;
  if cardinality(v_attendance.missing) > 0 then
    perform private.fail(format('Your attendance is not entered yet for: %s. Ask the subject teacher.',
      array_to_string(v_attendance.missing, ', ')));
  end if;
  if v_section.class_teacher_email is null then
    perform private.fail('No class teacher is set for your section yet. Ask the admin.');
  end if;
  if v_student.mentor_email is null then
    perform private.fail('No mentor is set for you yet. Ask your class teacher.');
  end if;
  select email into v_hod from public.staff_roles where role = 'hod' and department = v_section.department;
  if v_hod is null then
    perform private.fail(format('No HOD is set up for %s. Ask the admin to assign one.', v_section.department));
  end if;

  -- Someone can be moved to a role that may not approve after being allotted.
  select string_agg(e, ', ') into v_missing from (
    select faculty_email as e from public.subject_attendance where usn = v_student.usn
    union select v_section.class_teacher_email union select v_student.mentor_email
  ) named
  where not exists (
    select 1 from public.staff_roles r where r.email = named.e and r.role in ('staff', 'hod', 'admin'));
  if v_missing is not null then
    perform private.fail(format('These people may no longer approve NOCs: %s. Ask the admin to replace them.', v_missing));
  end if;

  select coalesce((select cleared from public.fee_status where usn = v_student.usn), false) into v_fees;

  -- Serialises double clicks: the second one waits here, then sees the first's row.
  perform pg_advisory_xact_lock(hashtextextended(v_window::text || v_student.usn, 0));
  select * into v_request from public.noc_requests
    where student_id = p_student and window_id = v_window for update;
  if found then
    if not (v_request.status = 'ineligible'
            or (v_request.status = 'condonation_pending' and v_request.condonation_doc_path is null)) then
      perform private.fail('You have already applied in this window.');
    end if;
    v_from := v_request.status;
    delete from public.approvals where request_id = v_request.id;
  elsif exists (select 1 from public.noc_requests where usn = v_student.usn and window_id = v_window) then
    perform private.fail(format('%s has already applied from another account. Ask the admin.', v_student.usn));
  end if;

  v_to := case
    when not v_fees or v_attendance.final < v_settings.condonation_floor then 'ineligible'
    when v_attendance.final < v_settings.attendance_threshold then 'condonation_pending'
    else 'pending_subject'
  end;
  insert into public.noc_requests as n (
    student_id, window_id, section_id, status, student_name, usn, department, semester,
    section_name, attendance_pct, attendance_threshold, condonation_floor, fees_cleared)
  values (
    p_student, v_window, v_section.id, v_to, v_student.name, v_student.usn, v_section.department,
    v_section.semester, v_section.name, v_attendance.final, v_settings.attendance_threshold,
    v_settings.condonation_floor, v_fees)
  on conflict (student_id, window_id) do update set
    status = excluded.status, section_id = excluded.section_id, student_name = excluded.student_name,
    usn = excluded.usn, department = excluded.department, semester = excluded.semester,
    section_name = excluded.section_name, attendance_pct = excluded.attendance_pct,
    attendance_threshold = excluded.attendance_threshold, condonation_floor = excluded.condonation_floor,
    fees_cleared = excluded.fees_cleared
  returning * into v_request;

  if v_to <> 'ineligible' then
    if v_to = 'condonation_pending' then
      insert into public.approvals (request_id, stage, approver_email)
      values (v_request.id, 'condonation_class', v_section.class_teacher_email), (v_request.id, 'condonation_hod', v_hod);
    end if;
    insert into public.approvals (request_id, stage, subject_code, subject_name, approver_name, approver_email,
      decision, reason, decided_at, decided_by)
    select v_request.id, 'subject', code, name, faculty_name, faculty_email,
      case when hold_reason is null then 'pending' else 'hold' end::public.approval_decision, hold_reason,
      case when hold_reason is not null then now() end, case when hold_reason is not null then faculty_email end
    from public.subject_attendance where usn = v_student.usn;
    insert into public.approvals (request_id, stage, approver_email)
    values (v_request.id, 'class', v_section.class_teacher_email), (v_request.id, 'mentor', v_student.mentor_email),
      (v_request.id, 'hod', v_hod);
    update public.approvals a set approver_name = r.name from public.staff_roles r
      where a.request_id = v_request.id and a.stage <> 'subject' and r.email = a.approver_email;
    v_to := private.derive_status(v_request.id);
    update public.noc_requests set status = v_to where id = v_request.id;
  end if;

  perform private.record_change(v_request.id, v_email,
    case when v_from is null then 'applied' else 're-checked' end, v_from, v_to,
    format('attendance %s%%, fees %s', v_attendance.final, case when v_fees then 'cleared' else 'due' end));
  return v_request.id;
end $$;

-- Same as before, except that an approver can release their own hold and approving a
-- subject clears the hold kept beside its attendance.
create or replace function public.decide_approval(
  p_approval uuid, p_actor text, p_decision public.approval_decision, p_reason text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.approvals;
  r public.noc_requests;
  v_role public.user_role;
  v_to public.request_status;
  v_reason text := nullif(btrim(p_reason), '');
begin
  select n.* into r from public.noc_requests n
    join public.approvals x on x.request_id = n.id where x.id = p_approval for update of n;
  if not found then perform private.fail('Approval not found.'); end if;
  select * into a from public.approvals where id = p_approval;

  select role into v_role from public.staff_roles where email = p_actor;
  if v_role is distinct from 'admin'
     and (a.approver_email <> p_actor or v_role is null or v_role not in ('staff', 'hod')) then
    perform private.fail('This request is not assigned to you.');
  end if;
  if p_decision not in ('approved', 'rejected', 'hold') then
    perform private.fail('Choose approve, reject or hold.');
  end if;
  if p_decision in ('rejected', 'hold') and v_reason is null then
    perform private.fail('Give a reason so the student knows what to do.');
  end if;
  if r.status in ('ineligible', 'rejected', 'approved', 'hall_ticket_issued') then
    perform private.fail('This request is closed.');
  end if;
  -- Approving a held row releases it, for when the student brings the work in person.
  if a.decision <> 'pending' and not (a.decision = 'hold' and p_decision = 'approved') then
    perform private.fail('This request is no longer waiting for you.');
  end if;
  if exists (select 1 from public.approvals
             where request_id = r.id and stage < a.stage and decision <> 'approved') then
    perform private.fail('An earlier stage has not approved this request yet.');
  end if;
  if a.stage = 'condonation_class' and r.condonation_doc_path is null then
    perform private.fail('The student has not uploaded a document yet.');
  end if;

  update public.approvals
    set decision = p_decision, reason = v_reason, decided_at = now(), decided_by = p_actor where id = p_approval;
  if a.stage = 'subject' and p_decision = 'approved' then
    update public.attendance t set hold_reason = null
      from public.allotments l join public.subjects j on j.id = l.subject_id
      where t.allotment_id = l.id and t.usn = r.usn and l.section_id = r.section_id and j.code = a.subject_code;
  end if;
  v_to := private.derive_status(r.id);

  update public.noc_requests set
    status = v_to,
    noc_number = case when v_to = 'approved'
      then format('NOC-%s-%s', to_char(now() at time zone 'Asia/Kolkata', 'YYYY'),
                  lpad(nextval('public.noc_number_seq')::text, 5, '0')) end,
    issued_at = case when v_to = 'approved' then now() end
  where id = r.id;

  perform private.record_change(r.id, p_actor,
    format('%s: %s', a.stage || coalesce(' ' || a.subject_code, ''), p_decision)
      || case when a.approver_email <> p_actor then format(' (admin, for %s)', a.approver_email) else '' end,
    r.status, v_to, v_reason,
    -- A second hold, or condonation moving to the HOD, leaves the status as it was.
    p_decision = 'hold' or (a.stage = 'condonation_class' and p_decision = 'approved'));
end $$;


-- Adds or updates students from a pasted list, creating sections it names that do not
-- exist yet. An empty mentor keeps the one already set.
--   p_rows: [{usn, name, email, semester, section, mentor_email}]
create function public.import_students(p_actor text, p_department text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_bad text; v_new text;
begin
  create temporary table incoming on commit drop as
    select * from jsonb_to_recordset(p_rows)
      as x(usn text, name text, email text, semester int, section text, mentor_email text);

  select string_agg(distinct i.mentor_email, ', ') into v_bad from pg_temp.incoming i
    where i.mentor_email <> '' and not exists (
      select 1 from public.staff_roles r where r.email = i.mentor_email and r.role in ('staff', 'hod', 'admin'));
  if v_bad is not null then
    perform private.fail(format('Add these mentors under Staff first: %s', v_bad));
  end if;
  -- A staff account would open other students' records. An admin already can.
  select string_agg(i.email, ', ') into v_bad from pg_temp.incoming i
    join public.staff_roles r on r.email = i.email and r.role <> 'admin';
  if v_bad is not null then
    perform private.fail(format('These are staff, so they cannot be students: %s', v_bad));
  end if;
  select string_agg(format('%s (%s)', i.email, s.usn), ', ') into v_bad from pg_temp.incoming i
    join public.students s on s.email = i.email and s.usn <> i.usn;
  if v_bad is not null then
    perform private.fail(format('These emails already belong to another USN: %s', v_bad));
  end if;

  with made as (
    insert into public.sections (department, semester, name)
    select distinct p_department, semester, section from pg_temp.incoming
    on conflict (department, semester, name) do nothing returning semester, name)
  select string_agg(semester || name, ', ' order by semester, name) into v_new from made;

  insert into public.students as s (usn, name, email, section_id, mentor_email)
  select i.usn, i.name, i.email, c.id, nullif(i.mentor_email, '')
  from pg_temp.incoming i
  join public.sections c on c.department = p_department and c.semester = i.semester and c.name = i.section
  on conflict (usn) do update set name = excluded.name, email = excluded.email, section_id = excluded.section_id,
    mentor_email = coalesce(excluded.mentor_email, s.mentor_email);

  insert into public.audit_log (actor_email, action, detail)
  values (p_actor, 'students saved', format('%s: %s students', p_department, jsonb_array_length(p_rows)));
  drop table pg_temp.incoming;
  return jsonb_build_object('new_sections', v_new);
end $$;

-- Adds staff from a pasted list. Someone who already has a role keeps it.
--   p_rows: [{name, email}]
create function public.import_staff(p_actor text, p_department text, p_rows jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_bad text;
begin
  select string_agg(s.email, ', ') into v_bad
    from jsonb_to_recordset(p_rows) as x(name text, email text) join public.students s on s.email = x.email;
  if v_bad is not null then
    perform private.fail(format('These are students, so they cannot be staff: %s', v_bad));
  end if;
  insert into public.staff_roles (email, name, role, department, assigned_by)
  select x.email, x.name, 'staff', p_department, p_actor from jsonb_to_recordset(p_rows) as x(name text, email text)
  on conflict (email) do update set name = excluded.name;
  insert into public.audit_log (actor_email, action, detail)
  values (p_actor, 'staff saved', (select string_agg(x.email, ', ') from jsonb_to_recordset(p_rows) as x(email text)));
end $$;

-- p_rows: [{usn, held, attended, enrolled, hold_reason}]
create function public.save_attendance(p_allotment uuid, p_actor text, p_rows jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_subject text;
begin
  select format('%s %s, %s %s%s', j.code, j.name, c.department, c.semester, c.name) into v_subject
    from public.allotments l
    join public.subjects j on j.id = l.subject_id
    join public.sections c on c.id = l.section_id
    join public.staff_roles r on r.email = p_actor
    where l.id = p_allotment
      and (r.role = 'admin' or (l.faculty_email = p_actor and r.role in ('staff', 'hod')));
  if v_subject is null then
    perform private.fail('This subject is not allotted to you.');
  end if;

  insert into public.attendance as t (allotment_id, usn, held, attended, enrolled, hold_reason, updated_by)
  select l.id, s.usn, x.held, x.attended, x.enrolled or not j.elective, nullif(btrim(x.hold_reason), ''), p_actor
  from jsonb_to_recordset(p_rows) as x(usn text, held int, attended int, enrolled boolean, hold_reason text)
  join public.allotments l on l.id = p_allotment
  join public.subjects j on j.id = l.subject_id
  join public.students s on s.usn = x.usn and s.section_id = l.section_id
  on conflict (allotment_id, usn) do update set held = excluded.held, attended = excluded.attended,
    enrolled = excluded.enrolled, hold_reason = excluded.hold_reason,
    updated_by = excluded.updated_by, updated_at = now()
  where (t.held, t.attended, t.enrolled, t.hold_reason)
    is distinct from (excluded.held, excluded.attended, excluded.enrolled, excluded.hold_reason);

  insert into public.audit_log (actor_email, action, detail) values (p_actor, 'attendance saved', v_subject);
end $$;

revoke execute on function private.derive_status from public, anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
