-- Apply before deploying the model/event code. Additive; legacy events remain
-- explicitly unverified rather than inferred to have been served by the baseline.
alter table public.recommendation_events
  add column model_version text,
  add column model_fallback text,
  add column experiment_id text,
  add column cohort text check (cohort in ('model', 'holdback')),
  add column list_id uuid,
  add column provenance_verified boolean not null default false,
  add constraint recommendation_event_experiment_pair
    check ((experiment_id is null) = (cohort is null)),
  add constraint recommendation_event_model_cohort
    check (model_version is null or (cohort is not null and cohort = 'model')),
  add constraint recommendation_event_fallback_model
    check (model_fallback is null or model_version is null),
  add constraint recommendation_event_verified_list
    check (not provenance_verified or list_id is not null);

create index recommendation_events_model_cohort
  on public.recommendation_events (experiment_id, cohort, model_version);
comment on column public.recommendation_events.model_version is
  'Actually served learned model for the original list. NULL includes baseline/legacy: inspect provenance_verified.';
comment on column public.recommendation_events.provenance_verified is
  'Server verified a signed owner-bound list receipt, including original model/cohort, positions and context hashes.';
