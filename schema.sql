begin;
create table public.myshift_schedules (
 user_id uuid primary key references auth.users(id) on delete cascade,
 state jsonb not null default '{"drafts":{},"history":[]}'::jsonb,
 revision bigint not null default 1 check (revision > 0),
 updated_at timestamptz not null default now(),
 constraint valid_state check (jsonb_typeof(state)='object' and state ? 'drafts' and state ? 'history'
 and jsonb_typeof(state->'drafts')='object' and jsonb_typeof(state->'history')='array' and octet_length(state::text) <= 524288)
);
alter table public.myshift_schedules enable row level security;
alter table public.myshift_schedules force row level security;
revoke all on table public.myshift_schedules from anon, public, authenticated;
grant select, insert, update on table public.myshift_schedules to authenticated;
create policy "Read own schedule" on public.myshift_schedules for select to authenticated using ((select auth.uid())=user_id);
create policy "Insert own schedule" on public.myshift_schedules for insert to authenticated with check ((select auth.uid())=user_id);
create policy "Update own schedule" on public.myshift_schedules for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
commit;
