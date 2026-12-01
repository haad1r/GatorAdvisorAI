-- Electives the student removed from their plan (#50): the planner picks
-- another option for the same requirement instead. Additive only.

alter table public.plans
  add column avoid text[] not null default '{}' check (cardinality(avoid) <= 60);
