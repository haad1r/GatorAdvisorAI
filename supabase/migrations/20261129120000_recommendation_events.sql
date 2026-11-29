-- Feedback and impressions for recommendations (#11): idempotent retries and
-- the versions needed to learn from them later. Additive; older columns are
-- unchanged.
alter table public.recommendation_events
  add column request_id            uuid,
  add column position              integer check (position >= 1),
  add column survey_version        text,
  add column interest_list_version text,
  add column context               jsonb not null default '{}'::jsonb
                                   check (jsonb_typeof(context) = 'object');

comment on column public.recommendation_events.request_id is
  'Chosen by the caller. Sending the same request again adds nothing.';
comment on column public.recommendation_events.position is
  'Where the course appeared in the list shown, from 1';

-- One row per (request, course, event). Rows without a request_id are never
-- treated as repeats of each other.
create unique index recommendation_events_request
  on public.recommendation_events (user_id, request_id, course_code, event);
