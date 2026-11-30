-- The schedule builder (#21 Schedule layout): times a student keeps free, and
-- functions that change a schedule in one transaction. No conflict or
-- registration checks here; who owns those is still open (#5 was closed).

create table public.schedule_blocks (
  id          uuid primary key default gen_random_uuid(),
  schedule_id uuid not null,
  user_id     text not null references public.profiles (user_id) on delete cascade,
  label       text not null default '' check (char_length(label) <= 40),
  day         text not null check (day in ('MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN')),
  start_time  time not null,
  end_time    time not null check (end_time > start_time),
  foreign key (schedule_id, user_id) references public.schedules (id, user_id) on delete cascade
);
create index on public.schedule_blocks (schedule_id);

alter table public.schedule_blocks enable row level security;
grant select, insert, update, delete on public.schedule_blocks to service_role;

-- Names are what the student sees; keep them short and non-empty.
alter table public.schedules add constraint schedules_name_length check (char_length(btrim(name)) between 1 and 60);

-- A new schedule for a term the schedule data covers. The student's first
-- schedule in a term becomes primary. p_copy_from copies another of the
-- student's schedules in the same term, sections, meetings and blocked times.
-- Raises P0002 when p_copy_from isn't theirs, P0413 past 10 per term, and a
-- foreign key error when there's no profile.
create function public.create_schedule(p_user_id text, p_term text, p_name text, p_copy_from uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id    uuid;
  v_new   uuid;
  s       record;
begin
  if not exists (select 1 from catalog.terms t where t.term = p_term and not t.closed) then
    raise exception 'no open term %', p_term using errcode = 'check_violation';
  end if;
  -- Serializes this student's creates, so the count and the primary choice can't race.
  perform 1 from public.profiles p where p.user_id = p_user_id for update;
  if not found then
    raise exception 'no profile' using errcode = 'foreign_key_violation';
  end if;
  if (select count(*) from public.schedules x where x.user_id = p_user_id and x.term = p_term) >= 10 then
    raise exception 'at most 10 schedules per term' using errcode = 'P0413';
  end if;
  if p_copy_from is not null and not exists (
    select 1 from public.schedules x where x.id = p_copy_from and x.user_id = p_user_id and x.term = p_term
  ) then
    raise exception 'schedule not found' using errcode = 'P0002';
  end if;

  insert into public.schedules (user_id, term, name, is_primary)
  values (p_user_id, p_term, p_name, not exists (
    select 1 from public.schedules x where x.user_id = p_user_id and x.term = p_term and x.is_primary
  ))
  returning id into v_id;

  if p_copy_from is not null then
    for s in select * from public.schedule_sections x where x.schedule_id = p_copy_from and x.user_id = p_user_id loop
      insert into public.schedule_sections (schedule_id, user_id, course_code, class_number, section)
      values (v_id, p_user_id, s.course_code, s.class_number, s.section)
      returning id into v_new;
      insert into public.schedule_meetings (schedule_section_id, user_id, kind, day, start_time, end_time, exam_date, location, online)
      select v_new, p_user_id, m.kind, m.day, m.start_time, m.end_time, m.exam_date, m.location, m.online
      from public.schedule_meetings m where m.schedule_section_id = s.id and m.user_id = p_user_id;
    end loop;
    insert into public.schedule_blocks (schedule_id, user_id, label, day, start_time, end_time)
    select v_id, p_user_id, b.label, b.day, b.start_time, b.end_time
    from public.schedule_blocks b where b.schedule_id = p_copy_from and b.user_id = p_user_id;
  end if;
  return v_id;
end
$$;

-- Replaces a schedule's name, sections, meetings and blocked times, only if
-- it's still at the version the client loaded (else P0409). Sections are
-- class numbers from catalog.sections for the schedule's term; the course and
-- section come from there, never from the client. Returns the new version.
-- p_sections: [{ class_number, meetings: [{ kind, day, start_time, end_time, exam_date, location, online }] }]
-- p_blocks:   [{ label, day, start_time, end_time }]
create function public.save_schedule(
  p_user_id          text,
  p_schedule_id      uuid,
  p_expected_version integer,
  p_name             text,
  p_sections         jsonb,
  p_blocks           jsonb
) returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_term    text;
  v_version integer;
  v_section uuid;
  item      jsonb;
begin
  select x.term, x.version into v_term, v_version
  from public.schedules x where x.id = p_schedule_id and x.user_id = p_user_id
  for update;
  if not found then
    raise exception 'schedule not found' using errcode = 'P0002';
  end if;
  if v_version is distinct from p_expected_version then
    raise exception 'STALE_WRITE: expected version %, found %', p_expected_version, v_version using errcode = 'P0409';
  end if;

  delete from public.schedule_sections x where x.schedule_id = p_schedule_id and x.user_id = p_user_id;
  delete from public.schedule_blocks x where x.schedule_id = p_schedule_id and x.user_id = p_user_id;

  for item in select * from jsonb_array_elements(coalesce(p_sections, '[]'::jsonb)) loop
    insert into public.schedule_sections (schedule_id, user_id, course_code, class_number, section)
    select p_schedule_id, p_user_id, upper(c.course_id), c.class_number, c.section
    from catalog.sections c where c.term = v_term and c.class_number = item ->> 'class_number'
    returning id into v_section;
    if v_section is null then
      raise exception 'class % is not offered in %', item ->> 'class_number', v_term using errcode = 'check_violation';
    end if;
    insert into public.schedule_meetings (schedule_section_id, user_id, kind, day, start_time, end_time, exam_date, location, online)
    select v_section, p_user_id, m.kind, m.day, m.start_time, m.end_time, m.exam_date, m.location, coalesce(m.online, false)
    from jsonb_to_recordset(coalesce(item -> 'meetings', '[]'::jsonb))
      as m(kind text, day text, start_time time, end_time time, exam_date date, location text, online boolean);
    v_section := null;
  end loop;

  insert into public.schedule_blocks (schedule_id, user_id, label, day, start_time, end_time)
  select p_schedule_id, p_user_id, coalesce(b.label, ''), b.day, b.start_time, b.end_time
  from jsonb_to_recordset(coalesce(p_blocks, '[]'::jsonb)) as b(label text, day text, start_time time, end_time time);

  update public.schedules x set name = p_name, version = v_version + 1 where x.id = p_schedule_id;
  return v_version + 1;
end
$$;

-- Makes one schedule the student's primary for its term (the one the week
-- calendar shows). Raises P0002 when it isn't theirs.
create function public.set_primary_schedule(p_user_id text, p_schedule_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_term text;
begin
  select x.term into v_term from public.schedules x where x.id = p_schedule_id and x.user_id = p_user_id for update;
  if not found then
    raise exception 'schedule not found' using errcode = 'P0002';
  end if;
  update public.schedules x set is_primary = false where x.user_id = p_user_id and x.term = v_term and x.is_primary and x.id <> p_schedule_id;
  update public.schedules x set is_primary = true where x.id = p_schedule_id and not x.is_primary;
end
$$;

-- Deletes a schedule (its sections, meetings and blocked times cascade). If it
-- was primary, the most recently changed one left in that term takes over.
create function public.delete_schedule(p_user_id text, p_schedule_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_term    text;
  v_primary boolean;
begin
  delete from public.schedules x where x.id = p_schedule_id and x.user_id = p_user_id
  returning x.term, x.is_primary into v_term, v_primary;
  if not found then
    raise exception 'schedule not found' using errcode = 'P0002';
  end if;
  if v_primary then
    update public.schedules x set is_primary = true
    where x.id = (
      select y.id from public.schedules y where y.user_id = p_user_id and y.term = v_term
      order by y.updated_at desc, y.created_at desc limit 1
    );
  end if;
end
$$;

-- Server only. Supabase grants new functions to the browser roles by default.
revoke execute on function public.create_schedule(text, text, text, uuid) from public, anon, authenticated;
revoke execute on function public.save_schedule(text, uuid, integer, text, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.set_primary_schedule(text, uuid) from public, anon, authenticated;
revoke execute on function public.delete_schedule(text, uuid) from public, anon, authenticated;
grant execute on function public.create_schedule(text, text, text, uuid) to service_role;
grant execute on function public.save_schedule(text, uuid, integer, text, jsonb, jsonb) to service_role;
grant execute on function public.set_primary_schedule(text, uuid) to service_role;
grant execute on function public.delete_schedule(text, uuid) to service_role;
