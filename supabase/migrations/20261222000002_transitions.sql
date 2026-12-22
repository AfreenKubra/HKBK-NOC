-- Every status change happens in one of these functions. Each one locks the
-- request row first, so two approvers clicking at the same moment are handled one
-- after the other, and writes the audit row and the student's notification in the
-- same transaction. Only the server (service_role) may call them.
--
-- Errors meant for the user are raised with SQLSTATE 'NOC01'.

create function private.fail(p_message text) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = 'NOC01', message = p_message;
end $$;

-- Status is always derived from the approval rows, never set by hand.
create function private.derive_status(p_request uuid) returns public.request_status
language sql stable set search_path = '' as $$
  select case
    when bool_or(decision = 'rejected') then 'rejected'
    when bool_or(decision = 'hold') then 'on_hold'
    else case min(stage) filter (where decision = 'pending')
      when 'condonation_class' then 'condonation_pending'
      when 'condonation_hod' then 'condonation_pending'
      when 'subject' then 'pending_subject'
      when 'class' then 'pending_class'
      when 'mentor' then 'pending_mentor'
      when 'hod' then 'pending_hod'
      else 'approved'
    end
  end::public.request_status
  from public.approvals where request_id = p_request
$$;

create function private.status_message(p_request uuid) returns text
language plpgsql stable set search_path = '' as $$
declare
  r public.noc_requests;
  a public.approvals;
begin
  select * into r from public.noc_requests where id = p_request;
  case r.status
    when 'ineligible' then
      if not r.fees_cleared then
        return 'Your NOC application is not eligible yet: your fees are not marked as cleared. Contact the accounts section, then check again.';
      end if;
      return format('Your NOC application is not eligible: attendance is %s%%, below the %s%% minimum for condonation.',
        r.attendance_pct, r.condonation_floor);
    when 'condonation_pending' then
      if r.condonation_doc_path is null then
        return format('Your attendance is %s%%, below %s%%. Upload a supporting document to request condonation.',
          r.attendance_pct, r.attendance_threshold);
      end if;
      if exists (select 1 from public.approvals
                 where request_id = p_request and stage = 'condonation_class' and decision = 'approved') then
        return 'Your class teacher supported your condonation request. It is now with the HOD.';
      end if;
      return 'Your condonation request is with your class teacher.';
    when 'pending_subject' then return 'Your NOC is with your subject teachers.';
    when 'pending_class' then return 'Your NOC is with your class teacher.';
    when 'pending_mentor' then return 'Your NOC is with your mentor.';
    when 'pending_hod' then return 'Your NOC is with the HOD for final approval.';
    when 'on_hold' then
      select * into a from public.approvals
        where request_id = p_request and decision = 'hold' order by decided_at desc limit 1;
      return format('Your NOC is on hold. Reason: "%s". Reply in the app to send it back.', a.reason);
    when 'rejected' then
      select * into a from public.approvals
        where request_id = p_request and decision = 'rejected' order by decided_at desc limit 1;
      return format('Your NOC was rejected. Reason: "%s"', a.reason);
    when 'approved' then
      return format('Your NOC is approved (%s). Download it from the app and collect your hall ticket.', r.noc_number);
    when 'hall_ticket_issued' then
      return format('Your hall ticket was issued against %s.', r.noc_number);
  end case;
end $$;

-- p_notify covers steps that move the request without changing its status, such as
-- condonation passing from the class teacher to the HOD.
create function private.record_change(
  p_request uuid, p_actor text, p_action text,
  p_from public.request_status, p_to public.request_status,
  p_detail text, p_notify boolean default false
) returns void
language plpgsql set search_path = '' as $$
begin
  insert into public.audit_log (request_id, actor_email, action, from_status, to_status, detail)
  values (p_request, p_actor, p_action, p_from, p_to, p_detail);
  if p_notify or p_from is distinct from p_to then
    insert into public.notifications (user_email, request_id, message)
    select p.email, p_request, private.status_message(p_request)
    from public.noc_requests r join public.profiles p on p.id = r.student_id
    where r.id = p_request;
  end if;
end $$;

-- Apply, or check again while nothing has been decided. The server passes what it
-- just read from the section sheet:
--   p_subjects: [{code, name, faculty_name, faculty_email}]
create function public.submit_application(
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
      select 1 from public.staff_roles r where r.email = named.e and r.role in ('staff', 'hod'))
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

create function public.submit_condonation(p_request uuid, p_student uuid, p_doc_path text)
returns void
language plpgsql security definer set search_path = '' as $$
declare r public.noc_requests; v_email text;
begin
  select * into r from public.noc_requests where id = p_request and student_id = p_student for update;
  if not found then perform private.fail('Request not found.'); end if;
  if r.status <> 'condonation_pending' or r.condonation_doc_path is not null then
    perform private.fail('This request is not waiting for a condonation document.');
  end if;
  select email into v_email from public.profiles where id = p_student;
  update public.noc_requests set condonation_doc_path = p_doc_path where id = p_request;
  perform private.record_change(p_request, v_email, 'condonation document uploaded', r.status, r.status, null, true);
end $$;

create function public.decide_approval(
  p_approval uuid, p_actor text, p_decision public.approval_decision, p_reason text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.approvals;
  r public.noc_requests;
  v_to public.request_status;
  v_reason text := nullif(btrim(p_reason), '');
begin
  select n.* into r from public.noc_requests n
    join public.approvals x on x.request_id = n.id where x.id = p_approval for update of n;
  if not found then perform private.fail('Approval not found.'); end if;
  select * into a from public.approvals where id = p_approval;

  if a.approver_email <> p_actor
     or not exists (select 1 from public.staff_roles where email = p_actor and role in ('staff', 'hod')) then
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
    set decision = p_decision, reason = v_reason, decided_at = now() where id = p_approval;
  v_to := private.derive_status(r.id);

  update public.noc_requests set
    status = v_to,
    noc_number = case when v_to = 'approved'
      then format('NOC-%s-%s', to_char(now() at time zone 'Asia/Kolkata', 'YYYY'),
                  lpad(nextval('public.noc_number_seq')::text, 5, '0')) end,
    issued_at = case when v_to = 'approved' then now() end
  where id = r.id;

  perform private.record_change(r.id, p_actor,
    format('%s: %s', a.stage || coalesce(' ' || a.subject_code, ''), p_decision),
    r.status, v_to, v_reason,
    -- A second hold, or condonation moving to the HOD, leaves the status as it was.
    p_decision = 'hold' or (a.stage = 'condonation_class' and p_decision = 'approved'));
end $$;

create function public.answer_hold(
  p_approval uuid, p_student uuid, p_response text, p_doc_path text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  a public.approvals;
  r public.noc_requests;
  v_email text;
  v_to public.request_status;
begin
  select n.* into r from public.noc_requests n
    join public.approvals x on x.request_id = n.id
    where x.id = p_approval and n.student_id = p_student for update of n;
  if not found then perform private.fail('Request not found.'); end if;
  select * into a from public.approvals where id = p_approval;
  if r.status = 'rejected' or a.decision <> 'hold' then
    perform private.fail('This hold has already been answered.');
  end if;
  if nullif(btrim(p_response), '') is null then
    perform private.fail('Write a reply for the approver.');
  end if;
  if p_doc_path is not null and a.stage not in ('condonation_class', 'condonation_hod') then
    perform private.fail('A document can only be replaced during condonation.');
  end if;

  select email into v_email from public.profiles where id = p_student;
  -- The reason stays so the approver sees what they asked alongside the reply.
  update public.approvals
    set decision = 'pending', student_response = btrim(p_response), decided_at = null where id = p_approval;
  v_to := private.derive_status(r.id);
  update public.noc_requests
    set status = v_to, condonation_doc_path = coalesce(p_doc_path, condonation_doc_path) where id = r.id;
  perform private.record_change(r.id, v_email,
    format('hold answered: %s', a.stage || coalesce(' ' || a.subject_code, '')), r.status, v_to, btrim(p_response));
end $$;

create function public.issue_hall_ticket(p_request uuid, p_actor text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.noc_requests;
begin
  if not exists (select 1 from public.staff_roles where email = p_actor and role = 'exam') then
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

-- Hands out unsent emails, each to one caller at a time. A claim lapses after ten
-- minutes in case the sender died; five failures and the email is given up on.
create function public.claim_notifications(p_limit int, p_request uuid default null)
returns setof public.notifications
language sql security definer set search_path = '' as $$
  update public.notifications set claimed_at = now(), attempts = attempts + 1
  where id in (
    select id from public.notifications
    where sent_at is null and attempts < 5
      and (claimed_at is null or claimed_at < now() - interval '10 minutes')
      and (p_request is null or request_id = p_request)
    order by created_at limit p_limit for update skip locked)
  returning *
$$;

-- Counts a chat message and says whether it is within the day's allowance.
create function public.use_chat_message(p_user uuid, p_daily_limit int) returns boolean
language sql security definer set search_path = '' as $$
  with used as (
    insert into public.chat_usage as u (user_id, day, messages)
    values (p_user, (now() at time zone 'Asia/Kolkata')::date, 1)
    on conflict (user_id, day) do update set messages = u.messages + 1
      where u.messages < p_daily_limit
    returning 1)
  select exists (select 1 from used)
$$;

revoke execute on all functions in schema private from public, anon;
revoke execute on function private.fail, private.derive_status, private.status_message, private.record_change
  from authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
