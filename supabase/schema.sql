-- Ledger Personal Finance: Supabase schema (Option A - offline-first JSONB sync)
-- Project: ledger-personal-finance (cohazhsniuivecdcelsq, ap-south-1)

create table if not exists public.ledger_records (
  user_id     uuid not null references auth.users(id) on delete cascade default auth.uid(),
  store_name  text not null check (store_name in (
    'transactions','accounts','categories','budgets','plans',
    'qtyPlans','qtyLogs','goals','assets','liabilities','settings'
  )),
  record_id   text not null,
  data        jsonb not null,
  deleted     boolean not null default false,
  updated_at  timestamptz not null default now(),
  primary key (user_id, store_name, record_id)
);

create index if not exists ledger_records_user_updated_idx
  on public.ledger_records (user_id, updated_at desc);

alter table public.ledger_records enable row level security;

drop policy if exists "ledger_records_select_own" on public.ledger_records;
create policy "ledger_records_select_own"
  on public.ledger_records
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "ledger_records_insert_own" on public.ledger_records;
create policy "ledger_records_insert_own"
  on public.ledger_records
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "ledger_records_update_own" on public.ledger_records;
create policy "ledger_records_update_own"
  on public.ledger_records
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "ledger_records_delete_own" on public.ledger_records;
create policy "ledger_records_delete_own"
  on public.ledger_records
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Server-maintained updated_at trigger so incremental delta sync never misses rows due to client clock skew
create or replace function public.set_ledger_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_ledger_records_updated_at on public.ledger_records;
create trigger trg_ledger_records_updated_at
  before insert or update on public.ledger_records
  for each row
  execute function public.set_ledger_updated_at();

revoke all on table public.ledger_records from anon;
grant select, insert, update, delete on table public.ledger_records to authenticated;
revoke execute on function public.set_ledger_updated_at() from public, anon, authenticated;
