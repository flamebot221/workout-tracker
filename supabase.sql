begin;
create table if not exists public.workout_versions (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (id ~ '^[a-f0-9]{64}$'),
  payload text not null check (octet_length(payload) <= 500000 and jsonb_typeof(payload::jsonb) = 'object'),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.workout_versions enable row level security;
revoke all on public.workout_versions from anon, authenticated;
grant select, insert on public.workout_versions to authenticated;
drop policy if exists read_own_workouts on public.workout_versions;
create policy read_own_workouts on public.workout_versions for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists save_own_workouts on public.workout_versions;
create policy save_own_workouts on public.workout_versions for insert to authenticated
  with check (user_id = (select auth.uid()));
commit;
