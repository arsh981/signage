-- SignageGeeks database setup. Paste into Supabase → SQL Editor → Run.
-- Safe to run again: it only creates what is missing and replaces the functions.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- tables
create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'New playlist',
  items uuid[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.videos (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  path text not null,
  url text not null,
  ext text not null default 'mp4',
  size bigint not null default 0,
  duration real,
  created_at timestamptz not null default now()
);

create table if not exists public.screens (
  id uuid primary key default gen_random_uuid(),
  token uuid not null unique default gen_random_uuid(),
  code text unique,
  paired boolean not null default false,
  name text,
  playlist_id uuid references public.playlists(id) on delete set null,
  muted boolean not null default false,
  model text,
  app_version text,
  last_seen timestamptz,
  paired_at timestamptz,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- security
-- Explicit API access (the project may have "grant API access to new tables" switched off).
grant usage on schema public to anon, authenticated;
revoke all on public.playlists, public.videos, public.screens from anon;
grant select, insert, update, delete on public.playlists, public.videos to authenticated;
grant select, update, delete on public.screens to authenticated;

-- Only signed-in users (you) can manage anything. New sign-ups are switched off
-- in Authentication settings, so the only users are the ones you add yourself.
alter table public.playlists enable row level security;
alter table public.videos enable row level security;
alter table public.screens enable row level security;

drop policy if exists "admin manages playlists" on public.playlists;
create policy "admin manages playlists" on public.playlists for all to authenticated using (true) with check (true);

drop policy if exists "admin manages videos" on public.videos;
create policy "admin manages videos" on public.videos for all to authenticated using (true) with check (true);

drop policy if exists "admin sees screens" on public.screens;
create policy "admin sees screens" on public.screens for select to authenticated using (paired);
drop policy if exists "admin edits screens" on public.screens;
create policy "admin edits screens" on public.screens for update to authenticated using (paired) with check (paired);
drop policy if exists "admin removes screens" on public.screens;
create policy "admin removes screens" on public.screens for delete to authenticated using (paired);

-- ---------------------------------------------------------------- TV (device) functions
-- A TV asks for a code when it first starts.
create or replace function public.device_register(p_model text default '')
returns json language plpgsql security definer set search_path = public as $$
declare v_code text; v_token uuid;
begin
  delete from screens where not paired and created_at < now() - interval '7 days';
  loop
    v_code := lpad((floor(random() * 1000000))::int::text, 6, '0');
    exit when not exists (select 1 from screens where code = v_code);
  end loop;
  insert into screens (code, model) values (v_code, left(coalesce(p_model, ''), 100))
  returning token into v_token;
  return json_build_object('token', v_token, 'code', v_code);
end $$;

-- A TV checks in every 30 seconds: what should I play?
create or replace function public.device_config(p_token uuid, p_app_version text default '')
returns json language plpgsql security definer set search_path = public as $$
declare s screens; p playlists; v_items json; v_version text;
begin
  select * into s from screens where token = p_token;
  if not found then return json_build_object('error', 'unknown_device'); end if;
  update screens set last_seen = now(), app_version = left(coalesce(p_app_version, ''), 40) where id = s.id;
  if not s.paired then return json_build_object('paired', false, 'code', s.code); end if;

  select * into p from playlists where id = s.playlist_id;
  select coalesce(json_agg(json_build_object('id', v.id, 'name', v.name, 'ext', v.ext, 'size', v.size, 'url', v.url) order by t.ord), '[]'::json)
    into v_items
    from unnest(coalesce(p.items, '{}'::uuid[])) with ordinality as t(vid, ord)
    join videos v on v.id = t.vid;
  v_version := left(md5(v_items::text || s.muted::text), 16);

  return json_build_object(
    'paired', true,
    'screen', json_build_object('id', s.id, 'name', s.name, 'muted', s.muted),
    'playlist', json_build_object('id', p.id, 'name', p.name, 'version', v_version, 'items', v_items)
  );
end $$;

-- Dashboard: connect a TV using the code it shows.
create or replace function public.pair_screen(p_code text, p_name text, p_playlist uuid default null, p_muted boolean default false)
returns json language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if coalesce(auth.role(), '') <> 'authenticated' then raise exception 'Please sign in first'; end if;
  update screens
     set paired = true, code = null,
         name = coalesce(nullif(trim(p_name), ''), 'Screen'),
         playlist_id = p_playlist, muted = coalesce(p_muted, false), paired_at = now()
   where not paired and code = regexp_replace(coalesce(p_code, ''), '\D', '', 'g')
  returning id into v_id;
  if v_id is null then raise exception 'No TV is showing that code. Check the number on the TV.'; end if;
  return json_build_object('id', v_id);
end $$;

revoke all on function public.device_register(text) from public;
revoke all on function public.device_config(uuid, text) from public;
revoke all on function public.pair_screen(text, text, uuid, boolean) from public;
grant execute on function public.device_register(text) to anon, authenticated;
grant execute on function public.device_config(uuid, text) to anon, authenticated;
revoke execute on function public.pair_screen(text, text, uuid, boolean) from anon;
grant execute on function public.pair_screen(text, text, uuid, boolean) to authenticated;

-- Deleting a video also takes it out of every playlist.
create or replace function public.videos_cleanup()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update playlists set items = array_remove(items, old.id) where old.id = any(items);
  return old;
end $$;
drop trigger if exists videos_cleanup on public.videos;
create trigger videos_cleanup after delete on public.videos for each row execute function public.videos_cleanup();

-- ---------------------------------------------------------------- video storage
-- Public bucket: TVs download videos by their web address. 50 MB per file (free plan limit).
insert into storage.buckets (id, name, public, file_size_limit)
values ('videos', 'videos', true, 52428800)
on conflict (id) do update set public = true;

drop policy if exists "admin uploads videos" on storage.objects;
create policy "admin uploads videos" on storage.objects for insert to authenticated with check (bucket_id = 'videos');
drop policy if exists "admin reads videos" on storage.objects;
create policy "admin reads videos" on storage.objects for select to authenticated using (bucket_id = 'videos');
drop policy if exists "admin updates videos" on storage.objects;
create policy "admin updates videos" on storage.objects for update to authenticated using (bucket_id = 'videos');
drop policy if exists "admin deletes videos" on storage.objects;
create policy "admin deletes videos" on storage.objects for delete to authenticated using (bucket_id = 'videos');
