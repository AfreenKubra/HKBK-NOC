-- Condonation is settled by the class teacher or the HOD, whoever decides first. Before,
-- the class teacher decided and then the HOD.

-- A hold by either one sends the request back to the student.
create or replace function private.derive_status(p_request uuid) returns public.request_status
language sql stable set search_path = '' as $$
  with open as (
    select min(stage) filter (where decision <> 'approved') as stage from public.approvals where request_id = p_request
  )
  select case
    when bool_or(a.decision = 'rejected') then 'rejected'
    when bool_or(a.decision = 'hold' and (a.stage = open.stage
      or (a.stage = 'condonation_hod' and open.stage = 'condonation_class'))) then 'on_hold'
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

create or replace function private.status_message(p_request uuid) returns text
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
      return 'Your condonation request is with your class teacher and the HOD. Either of them can approve it.';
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
  if a.stage not in ('condonation_class', 'condonation_hod') and exists (select 1 from public.approvals
             where request_id = r.id and stage < a.stage and decision <> 'approved') then
    perform private.fail('An earlier stage has not approved this request yet.');
  end if;
  if a.stage in ('condonation_class', 'condonation_hod') and r.condonation_doc_path is null then
    perform private.fail('The student has not uploaded a document yet.');
  end if;

  update public.approvals
    set decision = p_decision, reason = v_reason, decided_at = now(), decided_by = p_actor where id = p_approval;
  if a.stage = 'subject' and p_decision = 'approved' then
    update public.attendance t set hold_reason = null
      from public.allotments l join public.subjects j on j.id = l.subject_id
      where t.allotment_id = l.id and t.usn = r.usn and l.section_id = r.section_id and j.code = a.subject_code;
  end if;
  -- One yes settles condonation, so the other person is no longer asked.
  if a.stage in ('condonation_class', 'condonation_hod') and p_decision = 'approved' then
    delete from public.approvals
      where request_id = r.id and id <> a.id and stage in ('condonation_class', 'condonation_hod');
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
    -- A second hold leaves the status as it was.
    p_decision = 'hold');
end $$;
