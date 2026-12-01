-- Several plans per student, shown as tabs (#50): a plan can add programs on
-- top of the declared major (a minor or second major), and one plan is the
-- main one the dashboard and "Add to plan" use. Additive only.

alter table public.plans
  add column extra_programs text[] not null default '{}' check (cardinality(extra_programs) <= 3),
  add column is_primary boolean not null default false;

-- Each student's newest plan, the one in use until now, is their main plan.
update public.plans p
set is_primary = true
where p.id = (select q.id from public.plans q where q.user_id = p.user_id order by q.created_at desc limit 1);

create unique index plans_one_primary_per_user on public.plans (user_id) where is_primary;
