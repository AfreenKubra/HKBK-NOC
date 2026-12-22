-- An admin can do every role's work: decide any approval, mark fees, run the exam
-- section's pages, and be named as an approver in a sheet. The rules of the chain
-- still hold for them, and decided_by and the audit log say who really decided.

alter table public.approvals add column decided_by text;
update public.approvals set decided_by = approver_email where decided_at is not null;

create policy "admin reads requests" on public.noc_requests for select to authenticated
  using ((select private.my_role()) = 'admin');
create policy "admin reads approvals" on public.approvals for select to authenticated
  using ((select private.my_role()) = 'admin');
create policy "admin reads fees" on public.fee_status for select to authenticated
  using ((select private.my_role()) = 'admin');

-- The three functions below replace the versions in transitions.sql. Only the role
-- checks, decided_by and the audit wording differ.

create or replace function public.submit_application(
  p_student uuid, p_name text, p_attendance numeric,
  p_class_teacher text, p_mentor text, p_subjects jsonb
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_profile public.profiles;
  v_section public.sections;
  v_settings public.settings;
  v_window uuid;
  v_request public.noc_requests;
  v_from public.request_status;
  v_to public.request_status;
  v_fees boolean;
  v_hod text;
  v_missing text;
begin
  select * into v_profile from public.profiles where id = p_student;
  if v_profile.usn is null or v_profile.section_id is null then
    perform private.fail('Your account is not linked to a USN yet.');
  end if;
  select * into v_section from public.sections where id = v_profile.section_id;
  select * into v_settings from public.settings;

  select id into v_window from public.exam_windows where now() >= opens_at and now() < closes_at;
  if v_window is null then
    perform private.fail('No application window is open right now.');
  end if;

  if jsonb_array_length(p_subjects) = 0 then
    perform private.fail('No subjects were found for you in the section sheet. Ask your class teacher to check it.');
  end if;

  select email into v_hod from public.staff_roles
    where role = 'hod' and department = v_section.department;
  if v_hod is null then
    perform private.fail(format('No HOD is set up for %s. Ask the admin to assign one.', v_section.department));
  end if;

  -- Only people an admin has approved as staff can be named as approvers, so an
  -- edit to the sheet alone can never hand someone approval rights.
  select string_agg(e, ', ') into v_missing from (
    select distinct e from (
      select s ->> 'faculty_email' as e from jsonb_array_elements(p_subjects) s
      union all select p_class_teacher union all select p_mentor
    ) named
    where not exists (
      select 1 from public.staff_roles r where r.email = named.e and r.role in ('staff', 'hod', 'admin'))
  ) missing;
  if v_missing is not null then
    perform private.fail(format(
      'These approvers in your section sheet are not registered staff: %s. Ask the admin to re-check the sheet.', v_missing));
  end if;

  select coalesce((select cleared from public.fee_status where usn = v_profile.usn), false) into v_fees;

  v_to := case
    when not v_fees or p_attendance < v_settings.condonation_floor then 'ineligible'
    when p_attendance < v_settings.attendance_threshold then 'condonation_pending'
    else 'pending_subject'
  end;

  -- Serialises double clicks: the second one waits here, then sees the first's row.
  perform pg_advisory_xact_lock(hashtextextended(v_window::text || v_profile.usn, 0));
  select * into v_request from public.noc_requests
    where student_id = p_student and window_id = v_window for update;

  if found then
    if not (v_request.status = 'ineligible'
            or (v_request.status = 'condonation_pending' and v_request.condonation_doc_path is null)) then
      perform private.fail('You have already applied in this window.');
    end if;
    v_from := v_request.status;
    delete from public.approvals where request_id = v_request.id;
    update public.noc_requests set
      status = v_to, section_id = v_section.id, student_name = p_name, usn = v_profile.usn,
      department = v_section.department, semester = v_section.semester, section_name = v_section.name,
      attendance_pct = p_attendance, attendance_threshold = v_settings.attendance_threshold,
      condonation_floor = v_settings.condonation_floor, fees_cleared = v_fees
    where id = v_request.id;
  else
    insert into public.noc_requests (
      student_id, window_id, section_id, status, student_name, usn, department, semester,
      section_name, attendance_pct, attendance_threshold, condonation_floor, fees_cleared)
    values (
      p_student, v_window, v_section.id, v_to, p_name, v_profile.usn, v_section.department,
      v_section.semester, v_section.name, p_attendance, v_settings.attendance_threshold,
      v_settings.condonation_floor, v_fees)
    returning * into v_request;
  end if;

  if v_to <> 'ineligible' then
    if v_to = 'condonation_pending' then
      insert into public.approvals (request_id, stage, approver_email)
      values (v_request.id, 'condonation_class', p_class_teacher), (v_request.id, 'condonation_hod', v_hod);
    end if;
    insert into public.approvals (request_id, stage, subject_code, subject_name, approver_name, approver_email)
    select v_request.id, 'subject', s ->> 'code', s ->> 'name', s ->> 'faculty_name', s ->> 'faculty_email'
    from jsonb_array_elements(p_subjects) s;
    insert into public.approvals (request_id, stage, approver_email)
    values (v_request.id, 'class', p_class_teacher), (v_request.id, 'mentor', p_mentor), (v_request.id, 'hod', v_hod);
  end if;

  perform private.record_change(v_request.id, v_profile.email,
    case when v_from is null then 'applied' else 're-checked' end, v_from, v_to,
    format('attendance %s%%, fees %s', p_attendance, case when v_fees then 'cleared' else 'due' end));
  return v_request.id;
end $$;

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
  if a.decision <> 'pending' then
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

create or replace function public.issue_hall_ticket(p_request uuid, p_actor text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.noc_requests;
begin
  if not exists (select 1 from public.staff_roles where email = p_actor and role in ('exam', 'admin')) then
    perform private.fail('Only the exam section can issue hall tickets.');
  end if;
  select * into r from public.noc_requests where id = p_request for update;
  if not found then perform private.fail('Request not found.'); end if;
  if r.status = 'hall_ticket_issued' then
    perform private.fail('A hall ticket was already issued against this NOC.');
  end if;
  if r.status <> 'approved' then perform private.fail('This NOC is not approved.'); end if;
  update public.noc_requests set status = 'hall_ticket_issued',
    hall_ticket_issued_at = now(), hall_ticket_issued_by = p_actor where id = p_request;
  perform private.record_change(p_request, p_actor, 'hall ticket issued', r.status, 'hall_ticket_issued', null);
end $$;
