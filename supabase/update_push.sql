create table if not exists public.update_push_subscriptions (
  endpoint text primary key check (octet_length(endpoint) <= 2048),
  user_id uuid not null references auth.users(id) on delete cascade,
  keys jsonb not null
);

alter table public.update_push_subscriptions enable row level security;
revoke all on public.update_push_subscriptions from anon, authenticated;
grant select, insert, update, delete on public.update_push_subscriptions to service_role;
