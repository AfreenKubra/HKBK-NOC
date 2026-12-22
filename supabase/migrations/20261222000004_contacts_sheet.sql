-- Attendance, subjects and faculty names come from the department's own statement of
-- attendance. It holds no emails, USNs or mentors, so each section has a second
-- sheet for those. No section was registered before this, so there is nothing to fill in.

alter table public.sections add column contacts_sheet_id text not null;
alter table public.sections alter column sheet_tab drop default;
