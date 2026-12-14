-- The new course colours (lib/course-colors.ts). The old names stay allowed, so a
-- copy of the app from before this change keeps working; the app reads them as
-- the nearest new one (lib/server/course-colors.ts). No rows are changed.

alter table public.course_colors drop constraint course_colors_color_check;
alter table public.course_colors add constraint course_colors_color_check
  check (color in ('blue', 'green', 'yellow', 'orange', 'purple', 'grey', 'violet', 'sky', 'teal', 'slate'));
