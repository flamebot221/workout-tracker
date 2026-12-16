begin;

create schema if not exists myfit_private;
revoke all on schema myfit_private from public, anon, authenticated;
create table if not exists myfit_private.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
revoke all on myfit_private.admins from public, anon, authenticated;

create or replace function public.myfit_is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from myfit_private.admins where user_id = auth.uid()
  );
$$;

create or replace function public.myfit_user_report()
returns table (
  email text, joined_at timestamptz, last_sign_in timestamptz,
  sessions bigint, last_workout text
)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.myfit_is_admin() then
    raise insufficient_privilege using message = 'Admin access required';
  end if;

  return query
    with workouts as (
      select w.user_id, w.payload::jsonb as log
      from public.workout_versions w
    )
    select u.email::text, u.created_at, u.last_sign_in_at,
           count(distinct w.log->>'id'),
           max(w.log->>'date') filter (where w.log->>'date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
    from auth.users u left join workouts w on w.user_id = u.id
    group by u.id, u.email, u.created_at, u.last_sign_in_at
    order by u.last_sign_in_at desc nulls last, u.created_at desc;
end;
$$;

revoke all on function public.myfit_is_admin(), public.myfit_user_report() from public, anon;
grant execute on function public.myfit_is_admin(), public.myfit_user_report() to authenticated;
commit;

-- Assign access separately in the SQL Editor using the verified owner's Auth UUID.
-- insert into myfit_private.admins (user_id) values ('YOUR-USER-UUID') on conflict do nothing;
