-- The teacher a student typed for a class in a term whose sections aren't in
-- the schedule data (terms already over). Additive only.

alter table public.class_details
  add column instructor text check (instructor is null or char_length(instructor) between 1 and 80);
