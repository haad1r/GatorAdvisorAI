-- The colour a student gives a course on their schedule (lib/course-colors.ts).
-- One per course, kept apart from class_details so picking a colour never
-- creates a class entry. Additive only.

create table public.course_colors (
  user_id     text not null references public.profiles (user_id) on delete cascade,
  course_code text not null check (course_code ~ '^[A-Z]{3}[0-9]{4}[A-Z]?$'),
  color       text not null check (color in ('blue', 'violet', 'sky', 'teal', 'green', 'slate')),
  updated_at  timestamptz not null default now(),
  primary key (user_id, course_code)
);
create trigger course_colors_touch before update on public.course_colors
  for each row execute function public.touch_updated_at();

alter table public.course_colors enable row level security;
grant select, insert, update, delete on public.course_colors to service_role;
