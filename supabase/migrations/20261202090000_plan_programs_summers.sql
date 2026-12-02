-- A plan set up from "New plan" names its own programs (it can leave the
-- declared major out) and the summers it plans. Additive only: null keeps
-- the old meaning (the declared major plus extra_programs; every summer when
-- summer is on).

alter table public.plans
  add column program_ids text[] check (program_ids is null or cardinality(program_ids) between 1 and 6),
  add column summer_terms text[] check (summer_terms is null or cardinality(summer_terms) <= 12);
