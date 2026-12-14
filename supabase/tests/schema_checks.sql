\set ON_ERROR_STOP 1
-- Behavior checks for the initial schema. Seeds two made-up students (no real
-- data) and fails loudly if the database allows something it should refuse.
-- See docs/database.md "Testing it locally".

-- Helper: run a statement and fail the check if it does NOT raise.
create or replace function pg_temp.must_fail(label text, stmt text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    raise notice 'PASS  % (rejected: %)', label, sqlerrm;
    return;
  end;
  raise exception 'FAIL  % was allowed', label;
end $$;

-- Two students.
insert into profiles (user_id, email, preferred_name, class_standing, program_id, catalog_year, entry_term, expected_graduation)
values ('user_A', 'a@ufl.edu', 'Ann', 'sophomore', 'uglas-csc_bs', '2025-2026', 'Fall 2025', 'Spring 2029'),
       ('user_B', 'b@ufl.edu', 'Ben', 'freshman',  'uglas-csc_bs', '2026-2027', 'Fall 2026', 'Spring 2030');
insert into coursework_records (user_id) values ('user_A'), ('user_B');
insert into coursework (user_id, course_code, grade, credits, term, source, status, entered_via, review_status) values
  ('user_A', 'COP3502C', 'A', 4, 'Fall 2025', 'uf', 'completed', 'import', 'confirmed'),
  ('user_A', 'MUS1010', 'S', 0, 'Fall 2025', 'uf', 'completed', 'import', 'confirmed'),
  ('user_A', 'COP3503C', null, 4, 'Fall 2026', 'uf', 'in_progress', 'import', 'confirmed');
-- A transfer course: no term and no letter grade on the audit, but an institution.
insert into coursework (user_id, course_code, credits, source, institution, status, entered_via, review_status, original_label) values
  ('user_A', 'ENC1101', 3, 'transfer', 'Santa Fe College', 'completed', 'import', 'confirmed', 'ENC1101 at SFC');
insert into exam_credits (user_id, award_id, score, course_codes, credits, entered_via, review_status) values
  ('user_A', 'ap-psychology-3-5', 4, '{PSY2012}', 3, 'import', 'confirmed');
insert into elective_credits (user_id, label, credits, source, institution, entered_via, review_status) values
  ('user_A', 'SPN 1XXX elective', 3, 'transfer', 'Santa Fe College', 'import', 'confirmed');
insert into schedules (id, user_id, term, is_primary) values
  ('00000000-0000-0000-0000-00000000000a', 'user_A', '2268', true),
  ('00000000-0000-0000-0000-00000000000b', 'user_B', '2268', true);
insert into schedule_sections (id, schedule_id, user_id, course_code, class_number, section) values
  ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000a', 'user_A', 'COT3100', '11529', '5678');
insert into schedule_sections (schedule_id, user_id, course_code) values
  ('00000000-0000-0000-0000-00000000000a', 'user_A', 'MAC2311');
insert into schedule_meetings (schedule_section_id, user_id, kind, day, start_time, end_time, location) values
  ('00000000-0000-0000-0000-0000000000a1', 'user_A', 'lecture', 'MON', '10:40', '11:30', 'CSE A101');
insert into chat_conversations (id, user_id) values ('00000000-0000-0000-0000-0000000000c1', 'user_A');
insert into chat_messages (conversation_id, user_id, role, content) values ('00000000-0000-0000-0000-0000000000c1', 'user_A', 'user', 'hi');
insert into survey_submissions (user_id, survey_version, interest_list_version, answers) values ('user_A', 'survey_v1', 'interests_v1', '[]');
insert into recommendation_events (user_id, course_code, event, scoring_version) values ('user_A', 'COP3530', 'liked', 'scoring_v1');
insert into plans (id, user_id, program_id, catalog_year, target_graduation, record_version) values
  ('00000000-0000-0000-0000-0000000000f1', 'user_A', 'uglas-csc_bs', '2025-2026', 'Spring 2029', 1);
insert into class_details (user_id, term, course_code, class_number, meetings) values
  ('user_A', '2271', 'COP3503C', '11529', '[{"kind":"lecture","day":"MON"}]');
\echo seeded

select pg_temp.must_fail('the same class twice in a term',
  $$insert into class_details (user_id, term, course_code) values ('user_A', '2271', 'COP3503C')$$);
select pg_temp.must_fail('class details with a bad term',
  $$insert into class_details (user_id, term, course_code) values ('user_A', 'Spring 2027', 'COT3100')$$);
select pg_temp.must_fail('more than 8 meetings on a class',
  $$insert into class_details (user_id, term, course_code, meetings) values ('user_A', '2271', 'COT3100', '[1,2,3,4,5,6,7,8,9]')$$);

insert into course_colors (user_id, course_code, color) values ('user_A', 'COP3503C', 'teal');
select pg_temp.must_fail('a course colour that isn''t one of ours',
  $$insert into course_colors (user_id, course_code, color) values ('user_A', 'MAC2311', 'pink')$$);
select pg_temp.must_fail('a colour for a bad course code',
  $$insert into course_colors (user_id, course_code, color) values ('user_A', 'MAC 2311', 'teal')$$);
select pg_temp.must_fail('a colour for a user without a profile',
  $$insert into course_colors (user_id, course_code, color) values ('user_nobody', 'MAC2311', 'teal')$$);

-- The new palette, with the old names still allowed for a copy of the app from before it.
insert into course_colors (user_id, course_code, color) values ('user_A', 'PHY2048', 'orange'), ('user_A', 'PHY2049', 'violet');

insert into audit_dismissals (user_id, item_key) values ('user_A', 'warning::aa:0123456789');
select pg_temp.must_fail('the same note dismissed twice',
  $$insert into audit_dismissals (user_id, item_key) values ('user_A', 'warning::aa:0123456789')$$);
select pg_temp.must_fail('an empty dismissal key',
  $$insert into audit_dismissals (user_id, item_key) values ('user_A', '')$$);
select pg_temp.must_fail('a dismissal key over 200 characters',
  $$insert into audit_dismissals (user_id, item_key) values ('user_A', repeat('x', 201))$$);
select pg_temp.must_fail('a dismissal for a user without a profile',
  $$insert into audit_dismissals (user_id, item_key) values ('user_nobody', 'warning::aa:0123456789')$$);

-- Ownership: B can't hang rows off A's schedule / conversation / plan.
select pg_temp.must_fail('B adds a section to A''s schedule',
  $$insert into schedule_sections (schedule_id, user_id, course_code) values ('00000000-0000-0000-0000-00000000000a', 'user_B', 'MAC2313')$$);
select pg_temp.must_fail('B adds a meeting to A''s section',
  $$insert into schedule_meetings (schedule_section_id, user_id, kind) values ('00000000-0000-0000-0000-0000000000a1', 'user_B', 'lab')$$);
select pg_temp.must_fail('B posts into A''s conversation',
  $$insert into chat_messages (conversation_id, user_id, role, content) values ('00000000-0000-0000-0000-0000000000c1', 'user_B', 'user', 'x')$$);
select pg_temp.must_fail('B adds a course to A''s plan',
  $$insert into plan_courses (plan_id, user_id, term, course_code) values ('00000000-0000-0000-0000-0000000000f1', 'user_B', 'Fall 2027', 'COP3530')$$);

-- Bad values.
-- Each statement below is valid except for the one value its label names.
select pg_temp.must_fail('course code with a space', $$insert into coursework (user_id, course_code, grade, credits, term, source, status, entered_via, review_status) values ('user_A', 'COP 3530', 'A', 3, 'Fall 2025', 'uf', 'completed', 'manual', 'confirmed')$$);
select pg_temp.must_fail('negative credits', $$insert into coursework (user_id, course_code, grade, credits, term, source, status, entered_via, review_status) values ('user_A', 'COP3530', 'A', -1, 'Fall 2025', 'uf', 'completed', 'manual', 'confirmed')$$);
select pg_temp.must_fail('the old source value "transcript"', $$insert into coursework (user_id, course_code, grade, credits, term, source, status, entered_via, review_status) values ('user_A', 'COP3530', 'A', 3, 'Fall 2025', 'transcript', 'completed', 'manual', 'confirmed')$$);
select pg_temp.must_fail('a grade the engine doesn''t know (CR)', $$insert into coursework (user_id, course_code, grade, credits, term, source, status, entered_via, review_status) values ('user_A', 'COP3530', 'CR', 3, 'Fall 2025', 'uf', 'completed', 'manual', 'confirmed')$$);
select pg_temp.must_fail('an in-progress course with a grade', $$insert into coursework (user_id, course_code, grade, credits, term, source, status, entered_via, review_status) values ('user_A', 'COP3530', 'A', 3, 'Fall 2026', 'uf', 'in_progress', 'manual', 'confirmed')$$);
select pg_temp.must_fail('a UF course with no term', $$insert into coursework (user_id, course_code, grade, credits, source, status, entered_via, review_status) values ('user_A', 'COP3530', 'A', 3, 'uf', 'completed', 'manual', 'confirmed')$$);
select pg_temp.must_fail('a transfer course with no institution', $$insert into coursework (user_id, course_code, credits, source, status, entered_via, review_status) values ('user_A', 'MAC2311', 3, 'transfer', 'completed', 'manual', 'confirmed')$$);
select pg_temp.must_fail('an unknown entered_via', $$insert into coursework (user_id, course_code, grade, credits, term, source, status, entered_via, review_status) values ('user_A', 'COP3530', 'A', 3, 'Fall 2025', 'uf', 'completed', 'magic', 'confirmed')$$);
select pg_temp.must_fail('an exam credit with a bad course code', $$insert into exam_credits (user_id, award_id, score, course_codes, credits, entered_via, review_status) values ('user_A', 'ap-psychology-3-5', 4, '{PSY 2012}', 3, 'import', 'confirmed')$$);
select pg_temp.must_fail('an elective credit with no label', $$insert into elective_credits (user_id, label, credits, source, entered_via, review_status) values ('user_A', '', 3, 'transfer', 'import', 'confirmed')$$);
select pg_temp.must_fail('an elective credit from UF', $$insert into elective_credits (user_id, label, credits, source, entered_via, review_status) values ('user_A', 'x', 3, 'uf', 'import', 'confirmed')$$);
select pg_temp.must_fail('same course twice with no section', $$insert into schedule_sections (schedule_id, user_id, course_code) values ('00000000-0000-0000-0000-00000000000a', 'user_A', 'MAC2311')$$);
select pg_temp.must_fail('same class number twice in a schedule', $$insert into schedule_sections (schedule_id, user_id, course_code, class_number, section) values ('00000000-0000-0000-0000-00000000000a', 'user_A', 'COT3100', '11529', '9999')$$);
select pg_temp.must_fail('unknown source', $$insert into coursework (user_id, course_code, grade, credits, term, source, status, entered_via, review_status) values ('user_A', 'COP3530', 'A', 3, 'Fall 2025', 'magic', 'completed', 'manual', 'confirmed')$$);
select pg_temp.must_fail('two primary schedules in one term', $$insert into schedules (user_id, term, is_primary) values ('user_A', '2268', true)$$);
select pg_temp.must_fail('meeting ends before it starts', $$insert into schedule_meetings (schedule_section_id, user_id, kind, day, start_time, end_time) values ('00000000-0000-0000-0000-0000000000a1', 'user_A', 'lab', 'TUE', '11:00', '10:00')$$);
select pg_temp.must_fail('meeting with a day but no times', $$insert into schedule_meetings (schedule_section_id, user_id, kind, day) values ('00000000-0000-0000-0000-0000000000a1', 'user_A', 'lab', 'TUE')$$);
select pg_temp.must_fail('coursework for a student with no profile', $$insert into coursework (user_id, course_code, grade, credits, term, source, status, entered_via, review_status) values ('user_GONE', 'COP3530', 'A', 3, 'Fall 2025', 'uf', 'completed', 'manual', 'confirmed')$$);
select pg_temp.must_fail('exam credit for a student with no profile', $$insert into exam_credits (user_id, award_id, score, credits, entered_via, review_status) values ('user_GONE', 'ap-psychology-3-5', 4, 3, 'import', 'confirmed')$$);

-- The server (service_role) can read and load catalog, and reloading a
-- milestone updates it in place instead of adding a copy.
set role service_role;
do $$ declare n int;
begin
  insert into catalog.programs (id, name, kind, status, catalog_year, source_url, fetched_at)
  values ('test-prog', 'Test Program', 'major', 'published', '2026-2027', 'https://catalog.ufl.edu', now());
  for i in 1..2 loop
    insert into catalog.tracking_milestones (program_id, semester, position, kind, raw_text)
    values ('test-prog', 1, 1, 'note', 'reload ' || i)
    on conflict (program_id, semester, position) do update set raw_text = excluded.raw_text;
  end loop;
  select count(*) into n from catalog.tracking_milestones where program_id = 'test-prog';
  if n <> 1 then raise exception 'FAIL reloading a milestone left % rows', n; end if;
  perform count(*) from catalog.courses;
  raise notice 'PASS  service_role reads and loads catalog; a milestone reload upserts';
end $$;
reset role;
select pg_temp.must_fail('two milestones in the same position', $$insert into catalog.tracking_milestones (program_id, semester, position, kind, raw_text) values ('test-prog', 1, 1, 'note', 'copy')$$);
delete from catalog.programs where id = 'test-prog';

-- updated_at moves on update.
do $$ declare before timestamptz; after timestamptz;
begin
  select updated_at into before from profiles where user_id = 'user_A';
  perform pg_sleep(0.01);
  update profiles set preferred_name = 'Annie' where user_id = 'user_A';
  select updated_at into after from profiles where user_id = 'user_A';
  if after <= before then raise exception 'FAIL updated_at did not move'; end if;
  raise notice 'PASS  updated_at moves on update';
end $$;

-- Deleting a profile removes every private row for that student, and only theirs.
insert into account_deletions (user_id) values ('user_A');
delete from profiles where user_id = 'user_A';
do $$ declare leftover int; b_rows int;
begin
  select (select count(*) from coursework_records where user_id='user_A') + (select count(*) from coursework where user_id='user_A')
       + (select count(*) from exam_credits where user_id='user_A') + (select count(*) from elective_credits where user_id='user_A')
       + (select count(*) from survey_submissions where user_id='user_A') + (select count(*) from schedules where user_id='user_A')
       + (select count(*) from schedule_sections where user_id='user_A') + (select count(*) from schedule_meetings where user_id='user_A')
       + (select count(*) from plans where user_id='user_A') + (select count(*) from chat_conversations where user_id='user_A')
       + (select count(*) from chat_messages where user_id='user_A') + (select count(*) from recommendation_events where user_id='user_A')
       + (select count(*) from class_details where user_id='user_A')
    into leftover;
  if leftover <> 0 then raise exception 'FAIL % rows survived deleting user_A', leftover; end if;
  select count(*) into b_rows from schedules where user_id = 'user_B';
  if b_rows <> 1 then raise exception 'FAIL user_B lost data'; end if;
  if not exists (select 1 from account_deletions where user_id = 'user_A') then raise exception 'FAIL deletion log was removed'; end if;
  raise notice 'PASS  deleting a profile cascades to all 13 private tables, keeps user_B, keeps the deletion log';
end $$;

-- A queued job can't recreate data for a deleted student.
select pg_temp.must_fail('recreating data after deletion', $$insert into survey_submissions (user_id, survey_version, interest_list_version, answers) values ('user_A', 'survey_v1', 'interests_v1', '[]')$$);

-- Milestones: GPA rules (kind gpa) carry gpa_min and gpa_scope; nothing else does.
insert into catalog.programs (id, name, kind, status, catalog_year, source_url, fetched_at)
values ('test-gpa_bs', 'Test', 'major', 'published', '2026-2027', 'https://example.test', now());
insert into catalog.tracking_milestones (program_id, semester, position, kind, raw_text, gpa_min, gpa_scope)
values ('test-gpa_bs', 1, 1, 'gpa', '2.5 UF GPA required', 2.5, 'uf');
insert into catalog.tracking_milestones (program_id, semester, position, kind, slots, raw_text, min_grade)
values ('test-gpa_bs', 1, 2, 'courses', '[[["mac2311"]]]', 'MAC 2311 with a C', 'C');
\echo PASS  a gpa milestone and a course milestone with a minimum grade load
select pg_temp.must_fail('a gpa milestone with no gpa_min', $$insert into catalog.tracking_milestones (program_id, semester, position, kind, raw_text, gpa_scope) values ('test-gpa_bs', 2, 1, 'gpa', 'x', 'uf')$$);
select pg_temp.must_fail('a course milestone with a gpa_min', $$insert into catalog.tracking_milestones (program_id, semester, position, kind, raw_text, gpa_min, gpa_scope) values ('test-gpa_bs', 2, 1, 'courses', 'x', 2.0, 'uf')$$);
select pg_temp.must_fail('an unknown gpa scope', $$insert into catalog.tracking_milestones (program_id, semester, position, kind, raw_text, gpa_min, gpa_scope) values ('test-gpa_bs', 2, 1, 'gpa', 'x', 2.0, 'dept')$$);
select pg_temp.must_fail('a gpa above 4', $$insert into catalog.tracking_milestones (program_id, semester, position, kind, raw_text, gpa_min, gpa_scope) values ('test-gpa_bs', 2, 1, 'gpa', 'x', 4.5, 'uf')$$);
delete from catalog.programs where id = 'test-gpa_bs';

-- Freshness: terms record when their schedule data was fetched.
select fetched_at from catalog.terms limit 0;
\echo PASS  catalog.terms has fetched_at

-- save_coursework: replaces the whole record (attempts, exam credit, elective
-- credit, facts), bumps the version, refuses stale or partial saves.
do $$ declare v int; n_att int; n_exam int; n_elec int; aa boolean; lang boolean;
begin
  v := public.save_coursework('user_B', 1,
    '[{"course_code":"MAC2311","grade":"A","credits":4,"term":"Fall 2026","source":"uf","status":"completed","entered_via":"import","review_status":"confirmed"},
      {"course_code":"ENC1101","credits":3,"source":"transfer","institution":"Santa Fe College","status":"completed","entered_via":"import","review_status":"needs-review","original_label":"ENC1101 at SFC"}]',
    '[{"award_id":"ap-united-states-history-4-5","score":5,"course_codes":["AMH2010","AMH2020"],"credits":6,"entered_via":"import","review_status":"confirmed"}]',
    '[{"label":"SPN 1XXX elective","credits":3,"source":"transfer","institution":"Santa Fe College","entered_via":"import","review_status":"confirmed"}]',
    '{"has_florida_aa": true, "language_proficiency": false}');
  select count(*) into n_att from coursework where user_id = 'user_B';
  select count(*) into n_exam from exam_credits where user_id = 'user_B';
  select count(*) into n_elec from elective_credits where user_id = 'user_B';
  select has_florida_aa, language_proficiency into aa, lang from coursework_records where user_id = 'user_B';
  if v <> 2 or n_att <> 2 or n_exam <> 1 or n_elec <> 1 or aa is not true or lang is not false then
    raise exception 'FAIL first save: version %, % attempts, % exam, % elective, aa %, language %', v, n_att, n_exam, n_elec, aa, lang;
  end if;

  v := public.save_coursework('user_B', 2,
    '[{"course_code":"MAC2311","grade":"A","credits":4,"term":"Fall 2026","source":"uf","status":"completed","entered_via":"import","review_status":"confirmed"}]',
    '[]', '[]', '{}');
  select count(*) into n_att from coursework where user_id = 'user_B';
  select count(*) into n_exam from exam_credits where user_id = 'user_B';
  select count(*) into n_elec from elective_credits where user_id = 'user_B';
  select has_florida_aa, language_proficiency into aa, lang from coursework_records where user_id = 'user_B';
  if v <> 3 or n_att <> 1 or n_exam <> 0 or n_elec <> 0 or aa is not null or lang is not null then
    raise exception 'FAIL second save: version %, % attempts, % exam, % elective, aa %, language %', v, n_att, n_exam, n_elec, aa, lang;
  end if;
  raise notice 'PASS  save_coursework replaces the whole record, bumps the version, and a missing fact becomes unknown';
end $$;

do $$ begin
  perform public.save_coursework('user_B', 2, '[]', '[]', '[]', '{}');
  raise exception 'FAIL a save with an old version went through';
exception when sqlstate 'P0409' then
  raise notice 'PASS  a save with an old version raises P0409 (STALE_WRITE)';
end $$;
select pg_temp.must_fail('a save with no version', $$select public.save_coursework('user_B', null, '[]', '[]', '[]', '{}')$$);
select pg_temp.must_fail('a save with one bad attempt',
  $$select public.save_coursework('user_B', 3, '[{"course_code":"COP3530","grade":"A","credits":3,"term":"Fall 2025","source":"uf","status":"completed","entered_via":"manual","review_status":"confirmed"},{"course_code":"COP 3530","grade":"A","credits":3,"term":"Fall 2025","source":"uf","status":"completed","entered_via":"manual","review_status":"confirmed"}]', '[]', '[]', '{}')$$);
select pg_temp.must_fail('a save with one bad exam credit',
  $$select public.save_coursework('user_B', 3, '[]', '[{"award_id":"ap-psychology-3-5","score":4,"course_codes":["PSY 2012"],"credits":3,"entered_via":"import","review_status":"confirmed"}]', '[]', '{}')$$);
select pg_temp.must_fail('a save with a fact that isn''t true/false',
  $$select public.save_coursework('user_B', 3, '[]', '[]', '[]', '{"has_florida_aa": "maybe"}')$$);
select pg_temp.must_fail('a save for someone with no profile', $$select public.save_coursework('user_nobody', 0, '[]', '[]', '[]', '{}')$$);

do $$ declare v int; n int;
begin
  select version into v from coursework_records where user_id = 'user_B';
  select count(*) into n from coursework where user_id = 'user_B';
  if v <> 3 or n <> 1 then raise exception 'FAIL refused saves changed the record: version %, % rows', v, n; end if;
  raise notice 'PASS  refused saves leave the record and version untouched';
end $$;

insert into profiles (user_id, email, preferred_name, class_standing, program_id, catalog_year, entry_term, expected_graduation)
values ('user_C', 'c@ufl.edu', 'Cam', 'junior', 'uglas-csc_bs', '2024-2025', 'Fall 2024', 'Spring 2028');
do $$ begin
  if public.save_coursework('user_C', 0, '[]', '[]', '[]', '{}') <> 1 then raise exception 'FAIL first save for a new student'; end if;
  raise notice 'PASS  a new student starts at version 0 and their first save makes version 1';
end $$;

grant usage on schema public to anon, authenticated;
set role anon;
do $$ begin
  perform public.save_coursework('user_B', 3, '[]', '[]', '[]', '{}');
  raise exception 'FAIL the anon role can call save_coursework';
exception when insufficient_privilege then
  raise notice 'PASS  the anon role can''t call save_coursework';
end $$;
set role authenticated;
do $$ begin
  perform public.save_coursework('user_B', 3, '[]', '[]', '[]', '{}');
  raise exception 'FAIL the authenticated role can call save_coursework';
exception when insufficient_privilege then
  raise notice 'PASS  the authenticated role can''t call save_coursework';
end $$;
reset role;
select pg_temp.must_fail('the old 3-argument save_coursework', $$select public.save_coursework('user_B', 3, '[]'::jsonb)$$);

-- Recommendation events: a repeated request adds nothing; positions start at 1.
insert into recommendation_events (user_id, course_code, event, scoring_version, request_id, position)
values ('user_C', 'COP3530', 'shown', 'scoring_v1', '00000000-0000-0000-0000-0000000000f1', 1);
insert into recommendation_events (user_id, course_code, event, scoring_version, request_id, position)
values ('user_C', 'COP3530', 'shown', 'scoring_v1', '00000000-0000-0000-0000-0000000000f1', 1)
on conflict (user_id, request_id, course_code, event) do nothing;
do $$ begin
  if (select count(*) from recommendation_events where user_id = 'user_C') <> 1 then raise exception 'FAIL a repeated event was added'; end if;
  raise notice 'PASS  a repeated recommendation event adds nothing';
end $$;
select pg_temp.must_fail('an event position of 0', $$insert into recommendation_events (user_id, course_code, event, scoring_version, position) values ('user_C', 'COP3530', 'shown', 'scoring_v1', 0)$$);
select pg_temp.must_fail('event context that is not an object', $$insert into recommendation_events (user_id, course_code, event, scoring_version, context) values ('user_C', 'COP3530', 'shown', 'scoring_v1', '[1]')$$);

-- AI usage: every limit is checked and a refused use counts nothing.
do $$ declare r jsonb;
begin
  r := public.consume_ai_usage('user_C', 1, 100, 2, 1000, 250);
  if not (r->>'allowed')::boolean or (r->>'tokens')::int <> 100 then raise exception 'FAIL first use: %', r; end if;
  r := public.consume_ai_usage('user_C', 1, 100, 2, 1000, 250);
  if not (r->>'allowed')::boolean then raise exception 'FAIL second use: %', r; end if;
  r := public.consume_ai_usage('user_C', 1, 0, 2, 1000, 250);
  if r->>'reason' <> 'user_requests' or (r->>'requests')::int <> 2 then raise exception 'FAIL request cap: %', r; end if;
  r := public.consume_ai_usage('user_C', 0, 901, 2, 1000, 250);
  if r->>'reason' <> 'user_tokens' then raise exception 'FAIL token cap: %', r; end if;
  r := public.consume_ai_usage('user_B', 1, 60, 5, 1000, 250);
  if r->>'reason' <> 'global_tokens' then raise exception 'FAIL global cap: %', r; end if;
  if (select tokens from ai_usage_totals) <> 200 then raise exception 'FAIL a refused use was counted'; end if;
  raise notice 'PASS  AI usage limits hold and refused uses count nothing';
end $$;
select pg_temp.must_fail('usage for a student with no profile', $$select public.consume_ai_usage('user_A', 1, 1, 9, 9, 9999)$$);
select pg_temp.must_fail('negative usage', $$select public.consume_ai_usage('user_C', -1, 0, 9, 9, 9999)$$);
set role authenticated;
do $$ begin
  perform public.consume_ai_usage('user_C', 0, 0, 1, 1, 1);
  raise exception 'FAIL the authenticated role can call consume_ai_usage';
exception when insufficient_privilege then
  raise notice 'PASS  the authenticated role can''t call consume_ai_usage';
end $$;
reset role;
-- Learned-serving provenance: defaults distinguish old events from verified lists.
select pg_temp.must_fail('unpaired experiment cohort', $$insert into recommendation_events (user_id, course_code, event, scoring_version, experiment_id) values ('user_C', 'COP3530', 'shown', 'scoring_v1', 'exp1')$$);
select pg_temp.must_fail('model in a holdback cohort', $$insert into recommendation_events (user_id, course_code, event, scoring_version, model_version, experiment_id, cohort) values ('user_C', 'COP3530', 'shown', 'scoring_v1', 'model_test', 'exp1', 'holdback')$$);
select pg_temp.must_fail('verified event without a list', $$insert into recommendation_events (user_id, course_code, event, scoring_version, provenance_verified) values ('user_C', 'COP3530', 'shown', 'scoring_v1', true)$$);
insert into recommendation_events (user_id, course_code, event, scoring_version, model_version, experiment_id, cohort, list_id, provenance_verified)
values ('user_C', 'COP3530', 'shown', 'scoring_v1', 'model_test', 'exp1', 'model', gen_random_uuid(), true);
delete from profiles where user_id = 'user_C';
do $$ begin
  if exists (select 1 from ai_usage where user_id = 'user_C') then raise exception 'FAIL usage survived account deletion'; end if;
  if (select tokens from ai_usage_totals) <> 200 then raise exception 'FAIL deletion changed the daily total'; end if;
  raise notice 'PASS  deleting a student removes their usage, not the day''s total';
end $$;

-- Schedule builder: create, copy, save, primary, delete.
insert into catalog.terms (term, name, closed, complete) values ('2998', 'Test Open', false, true), ('2997', 'Test Closed', true, true);
insert into catalog.sections (term, class_number, course_id, section) values
  ('2998', '90001', 'cop3502c', '1001'), ('2998', '90002', 'mac2311', '2001'), ('2997', '90003', 'cop3502c', '1001');
insert into profiles (user_id, email, preferred_name, class_standing, program_id, catalog_year, entry_term, expected_graduation)
values ('user_D', 'd@ufl.edu', 'Dee', 'freshman', 'uglas-csc_bs', '2026-2027', 'Fall 2026', 'Spring 2030'),
       ('user_E', 'e@ufl.edu', 'Eve', 'freshman', 'uglas-csc_bs', '2026-2027', 'Fall 2026', 'Spring 2030');
do $$ declare a uuid; b uuid; c uuid; v int; n int;
begin
  a := public.create_schedule('user_D', '2998', 'First', null);
  b := public.create_schedule('user_D', '2998', 'Second', null);
  if not (select is_primary from schedules where id = a) or (select is_primary from schedules where id = b) then
    raise exception 'FAIL the first schedule in a term should be the only primary';
  end if;
  v := public.save_schedule('user_D', a, 1, 'First',
    '[{"class_number":"90001","meetings":[{"kind":"lecture","day":"MON","start_time":"10:40","end_time":"11:30","location":"CSE A101"},{"kind":"exam","day":"THU","start_time":"20:20","end_time":"22:10","exam_date":"2998-10-01"}]},{"class_number":"90002","meetings":[]}]',
    '[{"label":"Work","day":"TUE","start_time":"13:00","end_time":"17:00"}]');
  if v <> 2 then raise exception 'FAIL save returned version %', v; end if;
  if (select string_agg(course_code || '/' || section, ',' order by course_code) from schedule_sections where schedule_id = a) <> 'COP3502C/1001,MAC2311/2001' then
    raise exception 'FAIL the course and section should come from catalog.sections';
  end if;
  c := public.create_schedule('user_D', '2998', 'Copy', a);
  select count(*) into n from schedule_meetings m join schedule_sections s on s.id = m.schedule_section_id where s.schedule_id = c;
  if n <> 2 or (select count(*) from schedule_blocks where schedule_id = c) <> 1 then raise exception 'FAIL a copy should bring meetings and blocked times'; end if;
  perform public.save_schedule('user_D', a, 2, 'First', '[]', '[]');
  if (select count(*) from schedule_meetings m join schedule_sections s on s.id = m.schedule_section_id where s.schedule_id = c) <> 2 then
    raise exception 'FAIL saving the original changed its copy';
  end if;
  perform public.set_primary_schedule('user_D', b);
  if (select count(*) from schedules where user_id = 'user_D' and term = '2998' and is_primary) <> 1 or not (select is_primary from schedules where id = b) then
    raise exception 'FAIL set_primary_schedule should leave exactly one primary';
  end if;
  perform public.delete_schedule('user_D', b);
  if (select count(*) from schedules where user_id = 'user_D' and term = '2998' and is_primary) <> 1 then
    raise exception 'FAIL deleting the primary should promote another';
  end if;
  raise notice 'PASS  schedules: first is primary, save replaces, copy is independent, one primary, delete promotes';
end $$;
select pg_temp.must_fail('saving at an old version', $$select public.save_schedule('user_D', (select id from schedules where name = 'First'), 1, 'x', '[]', '[]')$$);
select pg_temp.must_fail('E saves D''s schedule', $$select public.save_schedule('user_E', (select id from schedules where name = 'First'), 3, 'x', '[]', '[]')$$);
select pg_temp.must_fail('E copies D''s schedule', $$select public.create_schedule('user_E', '2998', 'x', (select id from schedules where name = 'First'))$$);
select pg_temp.must_fail('E makes D''s schedule primary', $$select public.set_primary_schedule('user_E', (select id from schedules where name = 'First'))$$);
select pg_temp.must_fail('E deletes D''s schedule', $$select public.delete_schedule('user_E', (select id from schedules where name = 'First'))$$);
select pg_temp.must_fail('E adds a blocked time to D''s schedule', $$insert into schedule_blocks (schedule_id, user_id, day, start_time, end_time) values ((select id from schedules where name = 'First'), 'user_E', 'MON', '09:00', '10:00')$$);
select pg_temp.must_fail('a class from another term', $$select public.save_schedule('user_D', (select id from schedules where name = 'First'), 3, 'x', '[{"class_number":"90003","meetings":[]}]', '[]')$$);
select pg_temp.must_fail('a schedule for a closed term', $$select public.create_schedule('user_D', '2997', 'x', null)$$);
select pg_temp.must_fail('a schedule with no profile', $$select public.create_schedule('user_GONE', '2998', 'x', null)$$);
select pg_temp.must_fail('a blank schedule name', $$select public.save_schedule('user_D', (select id from schedules where name = 'First'), 3, '  ', '[]', '[]')$$);
select pg_temp.must_fail('a blocked time that ends before it starts', $$select public.save_schedule('user_D', (select id from schedules where name = 'First'), 3, 'x', '[]', '[{"day":"MON","start_time":"10:00","end_time":"09:00"}]')$$);
do $$ begin
  for i in 1..8 loop perform public.create_schedule('user_D', '2998', 'Many ' || i, null); end loop;
  begin
    perform public.create_schedule('user_D', '2998', 'Eleventh', null);
    raise exception 'FAIL an 11th schedule in a term was allowed';
  exception when sqlstate 'P0413' then
    raise notice 'PASS  at most 10 schedules per term';
  end;
end $$;
set role authenticated;
do $$ begin
  perform public.save_schedule('user_D', gen_random_uuid(), 1, 'x', '[]', '[]');
  raise exception 'FAIL the authenticated role can call save_schedule';
exception when insufficient_privilege then
  raise notice 'PASS  the authenticated role can''t call save_schedule';
end $$;
reset role;
delete from profiles where user_id in ('user_D', 'user_E');
do $$ begin
  if exists (select 1 from schedule_blocks where user_id = 'user_D') then raise exception 'FAIL blocked times survived account deletion'; end if;
  raise notice 'PASS  deleting a student removes their blocked times';
end $$;
delete from catalog.terms where term in ('2997', '2998');

-- RLS: a browser role with no policies sees nothing.
do $$ begin if not exists (select 1 from pg_roles where rolname = 'anon_test') then create role anon_test nologin; end if; end $$;
grant usage on schema public, catalog to anon_test;
grant select on all tables in schema public, catalog to anon_test;
set role anon_test;
do $$ declare n int;
begin
  select count(*) into n from profiles;
  if n <> 0 then raise exception 'FAIL anon role can read % profiles', n; end if;
  raise notice 'PASS  browser role reads 0 profiles even with SELECT granted (RLS)';
end $$;
reset role;
-- Tables added by later migrations don't get RLS from the initial loop.
do $$ declare missing text;
begin
  select string_agg(schemaname || '.' || tablename, ', ') into missing
  from pg_tables where schemaname in ('public', 'catalog') and not rowsecurity;
  if missing is not null then raise exception 'FAIL RLS is off on: %', missing; end if;
  raise notice 'PASS  RLS is on for every public and catalog table';
end $$;
-- Roles are server-wide, so clean up to keep the file rerunnable.
drop owned by anon_test;
drop role anon_test;
\echo ALL CHECKS PASSED
