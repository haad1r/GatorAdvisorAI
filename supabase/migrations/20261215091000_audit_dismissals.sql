-- Degree-audit warnings a student dismissed (lib/server/audit-items.ts). The key
-- is the warning's own, so the same warning stays hidden. Additive only.

create table public.audit_dismissals (
  user_id    text not null references public.profiles (user_id) on delete cascade,
  item_key   text not null check (char_length(item_key) between 1 and 200),
  created_at timestamptz not null default now(),
  primary key (user_id, item_key)
);

alter table public.audit_dismissals enable row level security;
grant select, insert, delete on public.audit_dismissals to service_role;
