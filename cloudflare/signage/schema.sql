-- SignageGeeks database on Neon (schema "signage", next to LoyaltyGeeks' tables).
-- The Worker runs this file by itself when signage.meta.version is below SCHEMA_VERSION
-- in cloudflare/signage/db.js, so there is nothing to paste anywhere. Safe to run again.
-- Ported from supabase/*.sql: same tables, same rules; auth.uid() became a p_user argument.

create extension if not exists pgcrypto;
create schema if not exists signage;

create table if not exists signage.meta (id int primary key default 1, version int not null);

-- ---------------------------------------------------------------- logins
create table if not exists signage.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text,            -- bcrypt; hashes copied from Supabase keep working
  created_at timestamptz not null default now()
);

create table if not exists signage.sessions (
  id text primary key,           -- sha-256 of the cookie value
  user_id uuid not null references signage.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists sessions_user on signage.sessions(user_id);

-- ---------------------------------------------------------------- accounts and payments
create table if not exists signage.accounts (
  user_id uuid primary key references signage.users(id) on delete cascade,
  email text,
  business_name text,
  is_owner boolean not null default false,
  trial_ends_at timestamptz not null default now() + interval '7 days',
  paid_until timestamptz,
  screens_paid int not null default 0,
  quota_gb numeric,
  last_order text,
  created_at timestamptz not null default now()
);

-- Payments (or plans set by an admin) for people who have no login yet; matched by email at sign-up.
create table if not exists signage.pending_payments (
  email text primary key,
  screens int not null,
  paid_until timestamptz not null,
  order_ref text,
  business_name text,
  quota_gb numeric,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- content
create table if not exists signage.playlists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references signage.users(id) on delete cascade,
  name text not null default 'New playlist',
  items uuid[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists signage.videos (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references signage.users(id) on delete cascade,
  name text not null,
  path text not null,            -- key in the R2 bucket (same as the old Supabase Storage path)
  url text not null,
  ext text not null default 'mp4',
  kind text not null default 'video',
  size bigint not null default 0,
  duration real,
  created_at timestamptz not null default now()
);

create table if not exists signage.screens (
  id uuid primary key default gen_random_uuid(),
  token uuid not null unique default gen_random_uuid(),
  code text unique,
  paired boolean not null default false,
  owner_id uuid references signage.users(id) on delete cascade,
  name text,
  playlist_id uuid references signage.playlists(id) on delete set null,
  media_id uuid references signage.videos(id) on delete set null,
  items uuid[] not null default '{}',
  muted boolean not null default false,
  model text,
  app_version text,
  last_seen timestamptz,
  paired_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists playlists_owner on signage.playlists(owner_id);
create index if not exists videos_owner on signage.videos(owner_id);
create index if not exists screens_owner on signage.screens(owner_id);

-- Deleting a video also takes it out of every playlist and screen list.
create or replace function signage.videos_cleanup()
returns trigger language plpgsql as $$
begin
  update signage.playlists set items = array_remove(items, old.id) where old.id = any(items);
  update signage.screens set items = array_remove(items, old.id) where old.id = any(items);
  return old;
end $$;
drop trigger if exists videos_cleanup on signage.videos;
create trigger videos_cleanup after delete on signage.videos for each row execute function signage.videos_cleanup();

-- ---------------------------------------------------------------- plan rules
create or replace function signage.account_limits(p_user uuid)
returns table (status text, active boolean, max_screens int, quota_bytes bigint)
language sql stable as $$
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
  from signage.accounts a where a.user_id = p_user;
$$;

create or replace function signage.am_owner(p_user uuid)
returns boolean language sql stable as $$
  select coalesce((select is_owner from signage.accounts where user_id = p_user), false);
$$;

create or replace function signage.my_account(p_user uuid)
returns json language plpgsql stable as $$
declare a signage.accounts; l record; used bigint; n int;
begin
  select * into a from signage.accounts where user_id = p_user;
  if not found then return null; end if;
  select * into l from signage.account_limits(a.user_id);
  select coalesce(sum(size), 0) into used from signage.videos where owner_id = a.user_id;
  select count(*) into n from signage.screens where owner_id = a.user_id and paired;
  return json_build_object(
    'email', a.email, 'business_name', a.business_name, 'status', l.status, 'active', l.active,
    'trial_ends_at', a.trial_ends_at, 'paid_until', a.paid_until, 'screens_paid', a.screens_paid,
    'max_screens', l.max_screens, 'screens_used', n, 'quota_bytes', l.quota_bytes, 'used_bytes', used);
end $$;

create or replace function signage.can_add_media(p_user uuid, p_size bigint)
returns boolean language sql stable as $$
  select coalesce((select l.active and (select coalesce(sum(size), 0) from signage.videos where owner_id = p_user) + coalesce(p_size, 0) <= l.quota_bytes
                   from signage.account_limits(p_user) l), false);
$$;

-- New login: make its account and pick up any payment or plan waiting for that email.
create or replace function signage.create_user(p_email text, p_hash text, p_business text default null)
returns uuid language plpgsql as $$
declare v_id uuid; v_email text := lower(trim(p_email)); pp signage.pending_payments;
begin
  insert into signage.users (email, password_hash) values (v_email, p_hash) returning id into v_id;
  insert into signage.accounts (user_id, email, business_name) values (v_id, v_email, nullif(trim(coalesce(p_business, '')), ''));
  select * into pp from signage.pending_payments where email = v_email;
  if found then
    update signage.accounts set screens_paid = pp.screens, paid_until = pp.paid_until, last_order = pp.order_ref,
                                business_name = coalesce(business_name, pp.business_name), quota_gb = pp.quota_gb
     where user_id = v_id;
    delete from signage.pending_payments where email = v_email;
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------- TV (device) functions
create or replace function signage.device_register(p_model text default '')
returns json language plpgsql as $$
declare v_code text; v_token uuid;
begin
  delete from signage.screens where not paired and created_at < now() - interval '7 days';
  loop
    v_code := lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from signage.screens where code = v_code);
  end loop;
  insert into signage.screens (code, model) values (v_code, left(coalesce(p_model, ''), 100))
  returning token into v_token;
  return json_build_object('token', v_token, 'code', v_code);
end $$;

create or replace function signage.device_config(p_token uuid, p_app_version text default '')
returns json language plpgsql as $$
declare s signage.screens; p signage.playlists; v_items json; v_version text; l record; v_name text; v_pid uuid;
begin
  select * into s from signage.screens where token = p_token;
  if not found then return json_build_object('error', 'unknown_device'); end if;
  update signage.screens set last_seen = now(), app_version = left(coalesce(p_app_version, ''), 40) where id = s.id;
  if not s.paired then return json_build_object('paired', false, 'code', s.code); end if;

  select * into l from signage.account_limits(s.owner_id);
  if not found or not l.active then
    return json_build_object('paired', true, 'blocked', true,
      'message', 'This screen''s SignageGeeks subscription has ended. Renew at hub.attiregeeks.com/signage',
      'screen', json_build_object('id', s.id, 'name', s.name, 'muted', s.muted));
  end if;

  if cardinality(s.items) > 0 then
    select coalesce(json_agg(json_build_object('id', replace(v.id::text, '-', ''), 'name', v.name, 'ext', v.ext, 'size', v.size, 'url', v.url,
                                               'kind', v.kind, 'duration', coalesce(v.duration, 10)) order by t.ord), '[]'::json)
      into v_items
      from unnest(s.items) with ordinality as t(vid, ord)
      join signage.videos v on v.id = t.vid and v.owner_id = s.owner_id;
    v_name := s.name; v_pid := null;
  elsif s.media_id is not null then
    select coalesce(json_agg(json_build_object('id', replace(v.id::text, '-', ''), 'name', v.name, 'ext', v.ext, 'size', v.size, 'url', v.url,
                                               'kind', v.kind, 'duration', coalesce(v.duration, 10))), '[]'::json), max(v.name)
      into v_items, v_name
      from signage.videos v where v.id = s.media_id and v.owner_id = s.owner_id;
    v_pid := null;
  else
    select * into p from signage.playlists where id = s.playlist_id;
    select coalesce(json_agg(json_build_object('id', replace(v.id::text, '-', ''), 'name', v.name, 'ext', v.ext, 'size', v.size, 'url', v.url,
                                               'kind', v.kind, 'duration', coalesce(v.duration, 10)) order by t.ord), '[]'::json)
      into v_items
      from unnest(coalesce(p.items, '{}'::uuid[])) with ordinality as t(vid, ord)
      join signage.videos v on v.id = t.vid and v.owner_id = s.owner_id;
    v_name := p.name; v_pid := p.id;
  end if;
  v_version := left(md5(v_items::text || s.muted::text), 16);

  return json_build_object(
    'paired', true,
    'screen', json_build_object('id', s.id, 'name', s.name, 'muted', s.muted),
    'playlist', json_build_object('id', v_pid, 'name', v_name, 'version', v_version, 'items', v_items)
  );
end $$;

create or replace function signage.pair_screen(p_user uuid, p_code text, p_name text, p_playlist uuid default null, p_muted boolean default false, p_media uuid default null)
returns json language plpgsql as $$
declare v_id uuid; l record; n int;
begin
  if p_user is null then raise exception 'Please sign in first'; end if;
  select * into l from signage.account_limits(p_user);
  if not found or not l.active then
    raise exception 'Your free trial has ended. Subscribe in the Billing tab to add screens.';
  end if;
  select count(*) into n from signage.screens where owner_id = p_user and paired;
  if n >= l.max_screens then
    raise exception 'Your plan allows % screen(s). Add more screens in the Billing tab.', l.max_screens;
  end if;
  if p_playlist is not null and not exists (select 1 from signage.playlists where id = p_playlist and owner_id = p_user) then p_playlist := null; end if;
  if p_media is not null and not exists (select 1 from signage.videos where id = p_media and owner_id = p_user) then p_media := null; end if;
  if p_media is not null then p_playlist := null; end if;
  update signage.screens
     set paired = true, code = null, owner_id = p_user,
         name = coalesce(nullif(trim(p_name), ''), 'Screen'),
         playlist_id = p_playlist, media_id = null,
         items = case when p_media is not null then array[p_media] else '{}'::uuid[] end,
         muted = coalesce(p_muted, false), paired_at = now()
   where not paired and code = regexp_replace(coalesce(p_code, ''), '\D', '', 'g')
  returning id into v_id;
  if v_id is null then raise exception 'No TV is showing that code. Check the number on the TV.'; end if;
  return json_build_object('id', v_id);
end $$;

-- ---------------------------------------------------------------- payments (Stripe webhook only)
create or replace function signage.apply_payment(p_email text, p_screens int, p_order text)
returns text language plpgsql as $$
declare v_email text := lower(trim(p_email)); v_until timestamptz := now() + interval '35 days';
begin
  if v_email is null or v_email = '' or coalesce(p_screens, 0) < 1 then return 'ignored'; end if;
  update signage.accounts set screens_paid = p_screens, paid_until = greatest(coalesce(paid_until, now()), v_until), last_order = p_order
   where email = v_email;
  if found then return 'applied'; end if;
  insert into signage.pending_payments (email, screens, paid_until, order_ref) values (v_email, p_screens, v_until, p_order)
  on conflict (email) do update set screens = excluded.screens, paid_until = excluded.paid_until, order_ref = excluded.order_ref;
  return 'pending';
end $$;

-- ---------------------------------------------------------------- admin (owner accounts only)
create or replace function signage.admin_accounts(p_admin uuid)
returns json language plpgsql stable as $$
declare r json;
begin
  if not signage.am_owner(p_admin) then raise exception 'Only the owner can see customers'; end if;
  select coalesce(json_agg(x order by x.created_at desc), '[]'::json) into r from (
    select a.email, a.business_name, l.status, a.is_owner, a.trial_ends_at, a.paid_until, a.screens_paid, a.quota_gb,
           a.last_order, a.created_at, l.max_screens, l.quota_bytes,
           (select count(*) from signage.screens s where s.owner_id = a.user_id and s.paired) as screens_used,
           (select coalesce(sum(size), 0) from signage.videos v where v.owner_id = a.user_id) as used_bytes,
           false as pending
      from signage.accounts a cross join lateral signage.account_limits(a.user_id) l
    union all
    select p.email, p.business_name, 'not signed in yet', false, null, p.paid_until, p.screens, p.quota_gb,
           p.order_ref, p.created_at, p.screens, null, 0, 0, true
      from signage.pending_payments p
  ) x;
  return r;
end $$;

create or replace function signage.admin_set_plan(p_admin uuid, p_email text, p_business text, p_screens int, p_until timestamptz, p_quota_gb numeric default null)
returns text language plpgsql as $$
declare v_email text := lower(trim(p_email));
begin
  if not signage.am_owner(p_admin) then raise exception 'Only the owner can change plans'; end if;
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email'; end if;
  if coalesce(p_screens, -1) < 0 or p_screens > 1000 then raise exception 'Screens must be between 0 and 1000'; end if;
  if p_until is null then raise exception 'Choose an end date'; end if;
  if p_quota_gb is not null and (p_quota_gb <= 0 or p_quota_gb > 1000) then raise exception 'Storage must be between 0 and 1000 GB'; end if;
  if exists (select 1 from signage.accounts where email = v_email and is_owner) then raise exception 'That is the owner account'; end if;
  update signage.accounts set screens_paid = p_screens, paid_until = p_until, quota_gb = p_quota_gb, last_order = 'manual',
                              business_name = coalesce(nullif(trim(p_business), ''), business_name)
   where email = v_email;
  if found then return 'updated'; end if;
  insert into signage.pending_payments (email, screens, paid_until, order_ref, business_name, quota_gb)
  values (v_email, p_screens, p_until, 'manual', nullif(trim(p_business), ''), p_quota_gb)
  on conflict (email) do update set screens = excluded.screens, paid_until = excluded.paid_until, order_ref = 'manual',
                                    business_name = excluded.business_name, quota_gb = excluded.quota_gb;
  return 'pending';
end $$;

create or replace function signage.admin_remove_pending(p_admin uuid, p_email text)
returns void language plpgsql as $$
begin
  if not signage.am_owner(p_admin) then raise exception 'Only the owner can do this'; end if;
  delete from signage.pending_payments where email = lower(trim(p_email));
end $$;

-- Deletes the customer's login and everything in it. Returns the media paths to remove from R2.
create or replace function signage.admin_delete_account(p_admin uuid, p_email text)
returns text[] language plpgsql as $$
declare v_user uuid; v_owner boolean; v_paths text[];
begin
  if not signage.am_owner(p_admin) then raise exception 'Only the owner can do this'; end if;
  select user_id, is_owner into v_user, v_owner from signage.accounts where email = lower(trim(p_email));
  if v_user is null then raise exception 'Account not found.'; end if;
  if v_owner then raise exception 'Remove admin access from this account first.'; end if;
  select coalesce(array_agg(path) filter (where path is not null), '{}') into v_paths from signage.videos where owner_id = v_user;
  delete from signage.users where id = v_user; -- cascades to account, sessions, screens, playlists, media rows
  return v_paths;
end $$;

create or replace function signage.admin_set_owner(p_admin uuid, p_email text, p_owner boolean)
returns void language plpgsql as $$
declare v_user uuid;
begin
  if not signage.am_owner(p_admin) then raise exception 'Only the owner can do this'; end if;
  select user_id into v_user from signage.accounts where email = lower(trim(p_email));
  if v_user is null then raise exception 'No SignageGeeks account with that email yet. Create the login first, then add it again.'; end if;
  if not p_owner then
    if v_user = p_admin then raise exception 'You cannot remove yourself.'; end if;
    if (select count(*) from signage.accounts where is_owner) <= 1 then raise exception 'There must be at least one admin.'; end if;
  end if;
  update signage.accounts set is_owner = p_owner where user_id = v_user;
end $$;
