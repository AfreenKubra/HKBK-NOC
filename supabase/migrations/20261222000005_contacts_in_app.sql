-- Emails, USNs and mentors are typed into the app, beside the names it reads from the
-- attendance sheet, instead of being kept in a second sheet. Shape, keyed by name:
--   {"faculty": {name: email}, "students": {name: {"usn", "email", "mentorEmail"}}}
-- No section was registered before this, so there is nothing to carry over.

alter table public.sections drop column contacts_sheet_id;
alter table public.sections drop column has_electives;
alter table public.sections add column contacts jsonb not null default '{"faculty": {}, "students": {}}';
