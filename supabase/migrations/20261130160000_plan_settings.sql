-- Plan settings the redesigned /plan page saves (#50): whether summers are
-- planned, whether the graduation term is the earliest the load allows or one
-- the student picked, and the courses picked over others where a requirement
-- offers a choice. Additive only; existing rows keep today's behaviour.

alter table public.plans
  add column summer boolean not null default false,
  add column target_mode text not null default 'chosen' check (target_mode in ('earliest', 'chosen')),
  add column prefer text[] not null default '{}' check (cardinality(prefer) <= 60);

-- Existing plans that saved a summer course were planned with summers on.
update public.plans p
set summer = true
where exists (select 1 from public.plan_courses c where c.plan_id = p.id and c.term like 'Summer %');
