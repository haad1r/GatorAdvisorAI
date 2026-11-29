-- Per-student and global usage limits for the AI advisor (#10). One call
-- checks every limit and counts the use, atomically.
create table public.ai_usage (
  user_id  text not null references public.profiles (user_id) on delete cascade,
  day      date not null,
  requests integer not null default 0 check (requests >= 0),
  tokens   bigint not null default 0 check (tokens >= 0),
  primary key (user_id, day)
);

-- Everyone's total for a day. Not tied to a student, so deleting an account
-- doesn't give back spend that already happened.
create table public.ai_usage_totals (
  day      date primary key,
  requests integer not null default 0 check (requests >= 0),
  tokens   bigint not null default 0 check (tokens >= 0)
);

alter table public.ai_usage enable row level security;
alter table public.ai_usage_totals enable row level security;
grant select, insert, update, delete on public.ai_usage, public.ai_usage_totals to service_role;

-- Days are UF days (America/New_York). A refused use counts nothing.
create function public.consume_ai_usage(
  p_user_id          text,
  p_requests         integer,
  p_tokens           bigint,
  p_user_request_cap integer,
  p_user_token_cap   bigint,
  p_global_token_cap bigint
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_day   date := (now() at time zone 'America/New_York')::date;
  mine    public.ai_usage%rowtype;
  total   public.ai_usage_totals%rowtype;
  refused text;
begin
  if p_requests is null or p_tokens is null or p_requests < 0 or p_tokens < 0
     or p_user_request_cap is null or p_user_token_cap is null or p_global_token_cap is null then
    raise exception 'usage amounts and limits must be 0 or more' using errcode = 'check_violation';
  end if;

  -- Locking the day's total first makes concurrent callers take turns.
  insert into public.ai_usage_totals (day) values (v_day) on conflict do nothing;
  select * into total from public.ai_usage_totals t where t.day = v_day for update;

  -- Fails with a foreign key error when there is no profile (e.g. deleted).
  insert into public.ai_usage (user_id, day) values (p_user_id, v_day) on conflict do nothing;
  select * into mine from public.ai_usage u where u.user_id = p_user_id and u.day = v_day for update;

  if mine.requests + p_requests > p_user_request_cap then
    refused := 'user_requests';
  elsif mine.tokens + p_tokens > p_user_token_cap then
    refused := 'user_tokens';
  elsif total.tokens + p_tokens > p_global_token_cap then
    refused := 'global_tokens';
  else
    update public.ai_usage u set requests = u.requests + p_requests, tokens = u.tokens + p_tokens
      where u.user_id = p_user_id and u.day = v_day;
    update public.ai_usage_totals t set requests = t.requests + p_requests, tokens = t.tokens + p_tokens
      where t.day = v_day;
    mine.requests := mine.requests + p_requests;
    mine.tokens := mine.tokens + p_tokens;
  end if;

  return jsonb_build_object('allowed', refused is null, 'reason', refused, 'requests', mine.requests, 'tokens', mine.tokens);
end
$$;

revoke execute on function public.consume_ai_usage(text, integer, bigint, integer, bigint, bigint) from public, anon, authenticated;
grant execute on function public.consume_ai_usage(text, integer, bigint, integer, bigint, bigint) to service_role;
