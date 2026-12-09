-- SignageGeeks v2: customer accounts, 7-day trial, per-screen subscriptions, images, storage quotas.
-- Run AFTER setup.sql. Safe to run again.

-- ---------------------------------------------------------------- accounts
create table if not exists public.accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  business_name text,
  is_owner boolean not null default false,
  trial_ends_at timestamptz not null default now() + interval '7 days',
  paid_until timestamptz,
  screens_paid int not null default 0,
  last_order text,
  created_at timestamptz not null default now()
);
alter table public.accounts enable row level security;
revoke all on public.accounts from anon, authenticated;
grant select on public.accounts to authenticated;
grant update (business_name) on public.accounts to authenticated;
drop policy if exists "own account read" on public.accounts;
create policy "own account read" on public.accounts for select to authenticated using (user_id = auth.uid());
drop policy if exists "own account rename" on public.accounts;
create policy "own account rename" on public.accounts for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Payments that arrived before the customer signed up (matched by email later).
create table if not exists public.pending_payments (
  email text primary key,
  screens int not null,
  paid_until timestamptz not null,
  order_ref text,
  created_at timestamptz not null default now()
);
alter table public.pending_payments enable row level security;
revoke all on public.pending_payments from anon, authenticated;

-- First run only: everyone who already has a login is the owner (you) with free unlimited use.
do $$ begin
  if not exists (select 1 from public.accounts) then
    insert into public.accounts (user_id, email, is_owner)
    select id, lower(email), true from auth.users
    on conflict (user_id) do nothing;
  end if;
end $$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare pp pending_payments;
begin
  insert into accounts (user_id, email, business_name)
  values (new.id, lower(new.email), nullif(trim(new.raw_user_meta_data->>'business_name'), ''))
  on conflict (user_id) do nothing;
  select * into pp from pending_payments where email = lower(new.email);
  if found then
    update accounts set screens_paid = pp.screens, paid_until = pp.paid_until, last_order = pp.order_ref where user_id = new.id;
    delete from pending_payments where email = pp.email;
  end if;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- What an account may do right now.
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
         when a.paid_until > now() then greatest(a.screens_paid, 1)::bigint * 1024 * 1024 * 1024
         when a.trial_ends_at > now() then 300::bigint * 1024 * 1024
         else 0::bigint end
  from accounts a where a.user_id = p_user;
$$;

-- Dashboard: my plan, usage and limits in one call.
create or replace function public.my_account()
returns json language plpgsql stable security definer set search_path = public as $$
declare a accounts; l record; used bigint; n int;
begin
  select * into a from accounts where user_id = auth.uid();
  if not found then return null; end if;
  select * into l from account_limits(a.user_id);
  select coalesce(sum(size), 0) into used from videos where owner_id = a.user_id;
  select count(*) into n from screens where owner_id = a.user_id and paired;
  return json_build_object(
    'email', a.email, 'business_name', a.business_name, 'status', l.status, 'active', l.active,
    'trial_ends_at', a.trial_ends_at, 'paid_until', a.paid_until, 'screens_paid', a.screens_paid,
    'max_screens', l.max_screens, 'screens_used', n, 'quota_bytes', l.quota_bytes, 'used_bytes', used);
end $$;

-- ---------------------------------------------------------------- ownership
alter table public.playlists add column if not exists owner_id uuid references auth.users(id) on delete cascade default auth.uid();
alter table public.videos add column if not exists owner_id uuid references auth.users(id) on delete cascade default auth.uid();
alter table public.videos add column if not exists kind text not null default 'video';
alter table public.screens add column if not exists owner_id uuid references auth.users(id) on delete cascade;

-- Existing data belongs to the owner account.
update public.playlists set owner_id = (select user_id from public.accounts where is_owner order by created_at limit 1) where owner_id is null;
update public.videos set owner_id = (select user_id from public.accounts where is_owner order by created_at limit 1) where owner_id is null;
update public.screens set owner_id = (select user_id from public.accounts where is_owner order by created_at limit 1) where owner_id is null and paired;

create or replace function public.can_add_media(p_size bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select l.active and (select coalesce(sum(size), 0) from videos where owner_id = auth.uid()) + coalesce(p_size, 0) <= l.quota_bytes
                   from account_limits(auth.uid()) l), false);
$$;

drop policy if exists "admin manages playlists" on public.playlists;
drop policy if exists "own playlists" on public.playlists;
create policy "own playlists" on public.playlists for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "admin manages videos" on public.videos;
drop policy if exists "own media read" on public.videos;
create policy "own media read" on public.videos for select to authenticated using (owner_id = auth.uid());
drop policy if exists "own media add" on public.videos;
create policy "own media add" on public.videos for insert to authenticated with check (owner_id = auth.uid() and public.can_add_media(size));
drop policy if exists "own media edit" on public.videos;
create policy "own media edit" on public.videos for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists "own media delete" on public.videos;
create policy "own media delete" on public.videos for delete to authenticated using (owner_id = auth.uid());

drop policy if exists "admin sees screens" on public.screens;
drop policy if exists "admin edits screens" on public.screens;
drop policy if exists "admin removes screens" on public.screens;
drop policy if exists "own screens read" on public.screens;
create policy "own screens read" on public.screens for select to authenticated using (paired and owner_id = auth.uid());
drop policy if exists "own screens edit" on public.screens;
create policy "own screens edit" on public.screens for update to authenticated using (paired and owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists "own screens remove" on public.screens;
create policy "own screens remove" on public.screens for delete to authenticated using (paired and owner_id = auth.uid());

-- ---------------------------------------------------------------- pairing with plan limits
create or replace function public.pair_screen(p_code text, p_name text, p_playlist uuid default null, p_muted boolean default false)
returns json language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_uid uuid := auth.uid(); l record; n int;
begin
  if v_uid is null then raise exception 'Please sign in first'; end if;
  select * into l from account_limits(v_uid);
  if not found or not l.active then
    raise exception 'Your free trial has ended. Subscribe in the Billing tab to add screens.';
  end if;
  select count(*) into n from screens where owner_id = v_uid and paired;
  if n >= l.max_screens then
    raise exception 'Your plan allows % screen(s). Add more screens in the Billing tab.', l.max_screens;
  end if;
  if p_playlist is not null and not exists (select 1 from playlists where id = p_playlist and owner_id = v_uid) then
    p_playlist := null;
  end if;
  update screens
     set paired = true, code = null, owner_id = v_uid,
         name = coalesce(nullif(trim(p_name), ''), 'Screen'),
         playlist_id = p_playlist, muted = coalesce(p_muted, false), paired_at = now()
   where not paired and code = regexp_replace(coalesce(p_code, ''), '\D', '', 'g')
  returning id into v_id;
  if v_id is null then raise exception 'No TV is showing that code. Check the number on the TV.'; end if;
  return json_build_object('id', v_id);
end $$;
revoke all on function public.pair_screen(text, text, uuid, boolean) from public, anon;
grant execute on function public.pair_screen(text, text, uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- TV check-in (adds images + subscription check)
create or replace function public.device_config(p_token uuid, p_app_version text default '')
returns json language plpgsql security definer set search_path = public as $$
declare s screens; p playlists; v_items json; v_version text; l record;
begin
  select * into s from screens where token = p_token;
  if not found then return json_build_object('error', 'unknown_device'); end if;
  update screens set last_seen = now(), app_version = left(coalesce(p_app_version, ''), 40) where id = s.id;
  if not s.paired then return json_build_object('paired', false, 'code', s.code); end if;

  select * into l from account_limits(s.owner_id);
  if not found or not l.active then
    return json_build_object('paired', true, 'blocked', true,
      'message', 'This screen''s SignageGeeks subscription has ended. Renew at attiregeeks.com/pages/signage-dashboard',
      'screen', json_build_object('id', s.id, 'name', s.name, 'muted', s.muted));
  end if;

  select * into p from playlists where id = s.playlist_id;
  select coalesce(json_agg(json_build_object('id', v.id, 'name', v.name, 'ext', v.ext, 'size', v.size, 'url', v.url,
                                             'kind', v.kind, 'duration', coalesce(v.duration, 10)) order by t.ord), '[]'::json)
    into v_items
    from unnest(coalesce(p.items, '{}'::uuid[])) with ordinality as t(vid, ord)
    join videos v on v.id = t.vid and v.owner_id = s.owner_id;
  v_version := left(md5(v_items::text || s.muted::text), 16);

  return json_build_object(
    'paired', true,
    'screen', json_build_object('id', s.id, 'name', s.name, 'muted', s.muted),
    'playlist', json_build_object('id', p.id, 'name', p.name, 'version', v_version, 'items', v_items)
  );
end $$;
revoke all on function public.device_config(uuid, text) from public;
grant execute on function public.device_config(uuid, text) to anon, authenticated;

-- ---------------------------------------------------------------- payments (called by the Shopify webhook only)
create or replace function public.apply_shopify_order(p_email text, p_screens int, p_order text)
returns text language plpgsql security definer set search_path = public as $$
declare v_email text := lower(trim(p_email)); v_until timestamptz := now() + interval '35 days';
begin
  if v_email is null or v_email = '' or coalesce(p_screens, 0) < 1 then return 'ignored'; end if;
  update accounts set screens_paid = p_screens, paid_until = greatest(coalesce(paid_until, now()), v_until), last_order = p_order
   where email = v_email;
  if found then return 'applied'; end if;
  insert into pending_payments (email, screens, paid_until, order_ref) values (v_email, p_screens, v_until, p_order)
  on conflict (email) do update set screens = excluded.screens, paid_until = excluded.paid_until, order_ref = excluded.order_ref;
  return 'pending';
end $$;
revoke all on function public.apply_shopify_order(text, int, text) from public, anon, authenticated;
grant execute on function public.apply_shopify_order(text, int, text) to service_role;

grant execute on function public.my_account() to authenticated;
revoke all on function public.account_limits(uuid) from public, anon, authenticated;
revoke all on function public.can_add_media(bigint) from public, anon;
grant execute on function public.can_add_media(bigint) to authenticated;

-- ---------------------------------------------------------------- storage: each account has its own folder
drop policy if exists "admin uploads videos" on storage.objects;
drop policy if exists "admin reads videos" on storage.objects;
drop policy if exists "admin updates videos" on storage.objects;
drop policy if exists "admin deletes videos" on storage.objects;
drop policy if exists "own folder upload" on storage.objects;
create policy "own folder upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "own folder read" on storage.objects;
create policy "own folder read" on storage.objects for select to authenticated
  using (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "own folder update" on storage.objects;
create policy "own folder update" on storage.objects for update to authenticated
  using (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "own folder delete" on storage.objects;
create policy "own folder delete" on storage.objects for delete to authenticated
  using (bucket_id = 'videos' and (storage.foldername(name))[1] = auth.uid()::text);
