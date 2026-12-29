-- MY LIFE OS: core database (Supabase / Postgres). Run once.
create table public.modules (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_]*$'),
  title text not null,
  enabled boolean not null default true,
  sort int not null default 0,
  settings jsonb not null default '{}',
  primary key (user_id, key)
);

-- Every module stores its items here, so new modules need no new tables.
create table public.records (
  id uuid primary key,                       -- made on the device: retries never duplicate
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  module text not null,
  kind text not null,                        -- budget_month, transaction, task, goal, event...
  data jsonb not null default '{}' check (jsonb_typeof(data) = 'object'),
  occurs_on date,                            -- calendar and monthly reports
  remind_at timestamptz,                     -- push reminders
  version int not null default 1,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,                    -- soft delete: history is kept
  check (kind <> 'transaction' or coalesce((data->>'amount')::numeric > 0, false))
);
create index on public.records (user_id, module, kind, occurs_on);
create index on public.records (user_id, updated_at);
create index on public.records (remind_at) where deleted_at is null;
create unique index one_budget_per_month on public.records (user_id, (data->>'month'))
  where kind = 'budget_month';

create table public.record_history (
  history_id bigint generated always as identity primary key,
  record_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  version int not null,
  data jsonb not null,
  saved_at timestamptz not null default now()
);

create table public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  keys jsonb not null
);

-- Conflict protection: an edit must send the version it was based on, plus one.
create function public.guard_record() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.version <> old.version + 1 then
    raise exception 'conflict: record changed on another device' using errcode = '40001';
  end if;
  if new.user_id <> old.user_id or new.id <> old.id then
    raise exception 'owner and id cannot change';
  end if;
  insert into public.record_history (record_id, user_id, version, data)
    values (old.id, old.user_id, old.version, old.data);
  new.updated_at := now();
  return new;
end $$;
create trigger records_guard before update on public.records
  for each row execute function public.guard_record();

alter table public.modules enable row level security;
alter table public.records enable row level security;
alter table public.record_history enable row level security;
alter table public.push_subscriptions enable row level security;
create policy own on public.modules for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_read on public.records for select to authenticated using (user_id = auth.uid());
create policy own_add on public.records for insert to authenticated with check (user_id = auth.uid());
create policy own_edit on public.records for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_read on public.record_history for select to authenticated using (user_id = auth.uid());
create policy own on public.push_subscriptions for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.modules, public.records, public.record_history, public.push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.modules, public.push_subscriptions to authenticated;
grant select, insert, update on public.records to authenticated;   -- no hard delete
grant select on public.record_history to authenticated;

alter publication supabase_realtime add table public.records, public.modules;
