-- v5: the owner can add customers by hand (screens, end date, optional storage) from the dashboard.
alter table public.accounts add column if not exists quota_gb numeric;
alter table public.pending_payments add column if not exists business_name text;
alter table public.pending_payments add column if not exists quota_gb numeric;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare pp pending_payments;
begin
  insert into accounts (user_id, email, business_name)
  values (new.id, lower(new.email), nullif(trim(new.raw_user_meta_data->>'business_name'), ''))
  on conflict (user_id) do nothing;
  select * into pp from pending_payments where email = lower(new.email);
  if found then
    update accounts set screens_paid = pp.screens, paid_until = pp.paid_until, last_order = pp.order_ref,
                        business_name = coalesce(business_name, pp.business_name), quota_gb = pp.quota_gb
     where user_id = new.id;
    delete from pending_payments where email = pp.email;
  end if;
  return new;
end $$;

create or replace function public.account_limits(p_user uuid)
returns table (status text, active boolean, max_screens int, quota_bytes bigint)
language sql stable security definer set search_path = public as $$
  select
    case when a.is_owner then 'owner'
         when a.paid_until > now() then 'active'
         when a.trial_ends_at > now() then 'trial'
         else 'expired' end,
    (a.is_owner or coalesce(a.paid_until > now(), false) or a.trial_ends_at > now()),
    case when a.is_owner then 100000
         when a.paid_until > now() then greatest(a.screens_paid, 1)
         when a.trial_ends_at > now() then 2
         else 0 end,
    case when a.is_owner then 20::bigint * 1024 * 1024 * 1024
         when a.paid_until > now() then coalesce((a.quota_gb * 1024 * 1024 * 1024)::bigint, greatest(a.screens_paid, 1)::bigint * 1024 * 1024 * 1024)
         when a.trial_ends_at > now() then 300::bigint * 1024 * 1024
         else 0::bigint end
  from accounts a where a.user_id = p_user;
$$;
revoke all on function public.account_limits(uuid) from public, anon, authenticated;

create or replace function public.am_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_owner from accounts where user_id = auth.uid()), false);
$$;

-- Owner: every customer with plan and usage, plus customers added but not signed in yet.
create or replace function public.admin_accounts()
returns json language plpgsql stable security definer set search_path = public as $$
declare r json;
begin
  if not am_owner() then raise exception 'Only the owner can see customers'; end if;
  select coalesce(json_agg(x order by x.created_at desc), '[]'::json) into r from (
    select a.email, a.business_name, l.status, a.is_owner, a.trial_ends_at, a.paid_until, a.screens_paid, a.quota_gb,
           a.last_order, a.created_at, l.max_screens, l.quota_bytes,
           (select count(*) from screens s where s.owner_id = a.user_id and s.paired) as screens_used,
           (select coalesce(sum(size), 0) from videos v where v.owner_id = a.user_id) as used_bytes,
           false as pending
      from accounts a cross join lateral account_limits(a.user_id) l
    union all
    select p.email, p.business_name, 'not signed in yet', false, null, p.paid_until, p.screens, p.quota_gb,
           p.order_ref, p.created_at, p.screens, null, 0, 0, true
      from pending_payments p
  ) x;
  return r;
end $$;

-- Owner: set a customer's plan by hand. Works before or after they have a login.
create or replace function public.admin_set_plan(p_email text, p_business text, p_screens int, p_until timestamptz, p_quota_gb numeric default null)
returns text language plpgsql security definer set search_path = public as $$
declare v_email text := lower(trim(p_email));
begin
  if not am_owner() then raise exception 'Only the owner can change plans'; end if;
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  if coalesce(p_screens, -1) < 0 or p_screens > 1000 then raise exception 'Screens must be between 0 and 1000'; end if;
  if p_until is null then raise exception 'Choose an end date'; end if;
  if p_quota_gb is not null and (p_quota_gb <= 0 or p_quota_gb > 1000) then raise exception 'Storage must be between 0 and 1000 GB'; end if;
  if exists (select 1 from accounts where email = v_email and is_owner) then raise exception 'That is the owner account'; end if;
  update accounts set screens_paid = p_screens, paid_until = p_until, quota_gb = p_quota_gb, last_order = 'manual',
                      business_name = coalesce(nullif(trim(p_business), ''), business_name)
   where email = v_email;
  if found then return 'updated'; end if;
  insert into pending_payments (email, screens, paid_until, order_ref, business_name, quota_gb)
  values (v_email, p_screens, p_until, 'manual', nullif(trim(p_business), ''), p_quota_gb)
  on conflict (email) do update set screens = excluded.screens, paid_until = excluded.paid_until, order_ref = 'manual',
                                    business_name = excluded.business_name, quota_gb = excluded.quota_gb;
  return 'pending';
end $$;

create or replace function public.admin_remove_pending(p_email text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not am_owner() then raise exception 'Only the owner can do this'; end if;
  delete from pending_payments where email = lower(trim(p_email));
end $$;

revoke all on function public.am_owner() from public, anon;
revoke all on function public.admin_accounts() from public, anon;
revoke all on function public.admin_set_plan(text, text, int, timestamptz, numeric) from public, anon;
revoke all on function public.admin_remove_pending(text) from public, anon;
grant execute on function public.am_owner() to authenticated;
grant execute on function public.admin_accounts() to authenticated;
grant execute on function public.admin_set_plan(text, text, int, timestamptz, numeric) to authenticated;
grant execute on function public.admin_remove_pending(text) to authenticated;
select 'v5 ok' as result;
