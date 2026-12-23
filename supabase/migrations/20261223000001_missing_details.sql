-- The department's statement of attendance has names but no USNs or emails. This lets a
-- section be loaded from it and the missing details be added afterwards.

-- Until the real USN is known, a student is kept under PENDING-<section>-<number>. The
-- foreign keys follow when it is replaced, so their attendance stays with them.
alter table public.students
  alter column email drop not null,
  add constraint email_needs_usn check (email is null or usn not like 'PENDING-%');

-- The teacher's name as the statement prints it, until their email is known.
alter table public.allotments add column sheet_faculty text check (btrim(sheet_faculty) <> '');

-- The average as the statement prints it. The statement rounds some subjects up and others
-- to the nearest whole number, so no single rule gives the same figure for everyone.
alter table public.attendance_credits add column statement_average int check (statement_average between 0 and 100);

create or replace view public.subject_attendance with (security_invoker = true) as
select s.usn, s.section_id, l.id as allotment_id, j.code, j.name, l.faculty_email, 
  case when l.faculty_email is null then l.sheet_faculty else f.name end as faculty_name,
  t.held, t.attended, round(100.0 * t.attended / t.held) as percent, t.hold_reason
from public.students s
join public.sections c on c.id = s.section_id
join public.subjects j on j.department = c.department and j.semester = c.semester
left join public.allotments l on l.section_id = c.id and l.subject_id = j.id
left join public.staff_roles f on f.email = l.faculty_email
left join public.attendance t on t.allotment_id = l.id and t.usn = s.usn
where not (j.elective and coalesce(t.enrolled, true) = false);

-- The average of the subjects, rounded up as the department's statement does, plus credit.
-- A student loaded from a statement keeps its average until a teacher changes a subject.
create or replace view public.student_attendance with (security_invoker = true) as
select s.usn, s.name, s.section_id, v.average, a.missing, a.subjects,
  coalesce(c.medical, 0) as medical, coalesce(c.sports, 0) as sports, coalesce(c.events, 0) as events,
  -- least() skips nulls, so without this check no attendance would count as 100%.
  case when v.average is not null then least(100, v.average + coalesce(c.medical + c.sports + c.events, 0)) end as final
from public.students s
left join public.attendance_credits c on c.usn = s.usn and c.section_id = s.section_id
cross join lateral (
  select -- The inner round drops the noise of repeating decimals, so exactly 75 stays 75.
    ceil(round(avg(100.0 * x.attended / x.held), 6)) as average,
    coalesce(array_agg(x.name order by x.code) filter (where x.percent is null), '{}') as missing,
    coalesce(jsonb_agg(jsonb_build_object('code', x.code, 'name', x.name, 'percent', x.percent,
      'held', x.held, 'attended', x.attended, 'hold_reason', x.hold_reason,
      'faculty_name', x.faculty_name) order by x.code), '[]') as subjects
  from public.subject_attendance x where x.usn = s.usn
) a
cross join lateral (select coalesce(c.statement_average, a.average) as average) v;

create or replace view public.allotment_progress with (security_invoker = true) as
select l.id, l.faculty_email, 
  case when l.faculty_email is null then l.sheet_faculty else f.name end as faculty_name, j.code, j.name, j.elective,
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

create or replace view public.section_progress with (security_invoker = true) as
select c.id,
  (select count(*) from public.students s where s.section_id = c.id) as students,
  (select count(*) from public.students s where s.section_id = c.id and s.mentor_email is null) as without_mentor,
  count(j.id) as subjects,
  count(j.id) filter (where l.faculty_email is null) as without_teacher,
  (select count(*) from public.students s where s.section_id = c.id and s.email is null) as without_email
from public.sections c
left join public.subjects j on j.department = c.department and j.semester = c.semester
left join public.allotments l on l.section_id = c.id and l.subject_id = j.id
group by c.id;

create or replace function public.import_students(p_actor text, p_department text, p_rows jsonb) returns jsonb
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

  -- A student loaded from an attendance statement is known by name only until now.
  update public.students s set usn = i.usn, email = i.email
  from pg_temp.incoming i
  join public.sections c on c.department = p_department and c.semester = i.semester and c.name = i.section
  where s.section_id = c.id and s.usn like 'PENDING-%' and lower(btrim(i.name)) = lower(s.name)
    and not exists (select 1 from public.students o where o.usn = i.usn);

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

create or replace function public.save_attendance(p_allotment uuid, p_actor text, p_rows jsonb) returns void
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

  -- New numbers replace the average that came with a statement. A hold alone does not.
  update public.attendance_credits c set statement_average = null
    from jsonb_to_recordset(p_rows) as x(usn text, held int, attended int, enrolled boolean)
    join public.allotments l on l.id = p_allotment
    left join public.attendance t on t.allotment_id = l.id and t.usn = x.usn
    where c.usn = x.usn and c.section_id = l.section_id
      and (t.held, t.attended, t.enrolled) is distinct from (x.held, x.attended, x.enrolled);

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

-- Fills in what a statement of attendance leaves out for one section.
--   p_faculty: [{name, email}], p_students: [{key, usn, email}] where key is the current USN
create function public.add_details(p_actor text, p_section uuid, p_faculty jsonb, p_students jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_bad text; v_department text;
begin
  select department into v_department from public.sections where id = p_section;
  if not found then perform private.fail('Section not found.'); end if;

  -- One transaction, and nothing is written until every check has passed.
  select string_agg(x.email, ', ') into v_bad
    from jsonb_to_recordset(p_faculty) as x(email text) join public.students s on s.email = x.email;
  if v_bad is not null then
    perform private.fail(format('These are students, so they cannot be staff: %s', v_bad));
  end if;
  select string_agg(x.email, ', ') into v_bad from jsonb_to_recordset(p_students) as x(email text)
    where exists (select 1 from public.staff_roles r where r.email = x.email and r.role <> 'admin')
      or exists (select 1 from jsonb_to_recordset(p_faculty) as f(email text) where f.email = x.email);
  if v_bad is not null then
    perform private.fail(format('These are staff, so they cannot be students: %s', v_bad));
  end if;
  select string_agg(format('%s (%s)', s.name, s.usn), ', ') into v_bad
    from jsonb_to_recordset(p_students) as x(key text, usn text, email text)
    join public.students s on s.usn <> x.key and (s.usn = x.usn or s.email = x.email);
  if v_bad is not null then
    perform private.fail(format('That USN or email already belongs to: %s', v_bad));
  end if;

  insert into public.staff_roles as r (email, name, role, department, assigned_by)
  select x.email, min(x.name), 'staff', v_department, p_actor
    from jsonb_to_recordset(p_faculty) as x(name text, email text) group by x.email
  on conflict (email) do update set name = coalesce(r.name, excluded.name);
  update public.allotments l set faculty_email = x.email
    from jsonb_to_recordset(p_faculty) as x(name text, email text)
    where l.section_id = p_section and l.faculty_email is null and l.sheet_faculty = x.name;
  update public.students s set usn = x.usn, email = x.email
    from jsonb_to_recordset(p_students) as x(key text, usn text, email text)
    where s.usn = x.key and s.section_id = p_section and s.email is null;

  insert into public.audit_log (actor_email, action, detail)
  select p_actor, 'details added', format('%s %s%s: %s teachers, %s students', department, semester, name,
    jsonb_array_length(p_faculty), jsonb_array_length(p_students)) from public.sections where id = p_section;
end $$;

revoke execute on function public.add_details from public, anon, authenticated;
grant execute on function public.add_details to service_role;
