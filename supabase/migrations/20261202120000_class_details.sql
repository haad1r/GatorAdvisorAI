-- What a student has entered about a class they're planning: the section they
-- picked and its meeting times, kept with the class (term and course), not
-- with a schedule. Also each plan's degree total, for its tab. Additive only.

create table public.class_details (
  id           uuid primary key default gen_random_uuid(),
  user_id      text not null references public.profiles (user_id) on delete cascade,
  term         text not null check (term ~ '^[0-9]{4}$'),                    -- "2271"
  course_code  text not null check (course_code ~ '^[A-Z]{3}[0-9]{4}[A-Z]?$'),
  class_number text check (class_number ~ '^[0-9]{1,6}$'),                   -- null: no section picked yet
  -- MeetingEntry[] from lib/api/types.ts, validated by the server.
  meetings     jsonb not null default '[]' check (jsonb_typeof(meetings) = 'array' and jsonb_array_length(meetings) <= 8),
  updated_at   timestamptz not null default now(),
  unique (user_id, term, course_code)
);
create trigger class_details_touch before update on public.class_details
  for each row execute function public.touch_updated_at();

alter table public.class_details enable row level security;
grant select, insert, update, delete on public.class_details to service_role;

alter table public.plans
  add column total_credits integer check (total_credits is null or total_credits >= 0);
