-- v4: a screen can play its own ordered list of videos/images (no playlist needed).
alter table public.screens add column if not exists items uuid[] not null default '{}';
update public.screens set items = array[media_id], media_id = null where media_id is not null;

create or replace function public.videos_cleanup()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update playlists set items = array_remove(items, old.id) where old.id = any(items);
  update screens set items = array_remove(items, old.id) where old.id = any(items);
  return old;
end $$;

create or replace function public.pair_screen(p_code text, p_name text, p_playlist uuid default null, p_muted boolean default false, p_media uuid default null)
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
  if p_playlist is not null and not exists (select 1 from playlists where id = p_playlist and owner_id = v_uid) then p_playlist := null; end if;
  if p_media is not null and not exists (select 1 from videos where id = p_media and owner_id = v_uid) then p_media := null; end if;
  if p_media is not null then p_playlist := null; end if;
  update screens
     set paired = true, code = null, owner_id = v_uid,
         name = coalesce(nullif(trim(p_name), ''), 'Screen'),
         playlist_id = p_playlist, media_id = null,
         items = case when p_media is not null then array[p_media] else '{}'::uuid[] end, muted = coalesce(p_muted, false), paired_at = now()
   where not paired and code = regexp_replace(coalesce(p_code, ''), '\D', '', 'g')
  returning id into v_id;
  if v_id is null then raise exception 'No TV is showing that code. Check the number on the TV.'; end if;
  return json_build_object('id', v_id);
end $$;
revoke all on function public.pair_screen(text, text, uuid, boolean, uuid) from public, anon;
grant execute on function public.pair_screen(text, text, uuid, boolean, uuid) to authenticated;

create or replace function public.device_config(p_token uuid, p_app_version text default '')
returns json language plpgsql security definer set search_path = public as $$
declare s screens; p playlists; v_items json; v_version text; l record; v_name text; v_pid uuid;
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

  if cardinality(s.items) > 0 then
    select coalesce(json_agg(json_build_object('id', replace(v.id::text, '-', ''), 'name', v.name, 'ext', v.ext, 'size', v.size, 'url', v.url,
                                               'kind', v.kind, 'duration', coalesce(v.duration, 10)) order by t.ord), '[]'::json)
      into v_items
      from unnest(s.items) with ordinality as t(vid, ord)
      join videos v on v.id = t.vid and v.owner_id = s.owner_id;
    v_name := s.name; v_pid := null;
  elsif s.media_id is not null then
    -- One video or image straight on the screen.
    select coalesce(json_agg(json_build_object('id', replace(v.id::text, '-', ''), 'name', v.name, 'ext', v.ext, 'size', v.size, 'url', v.url,
                                               'kind', v.kind, 'duration', coalesce(v.duration, 10))), '[]'::json), max(v.name)
      into v_items, v_name
      from videos v where v.id = s.media_id and v.owner_id = s.owner_id;
    v_pid := null;
  else
    select * into p from playlists where id = s.playlist_id;
    select coalesce(json_agg(json_build_object('id', replace(v.id::text, '-', ''), 'name', v.name, 'ext', v.ext, 'size', v.size, 'url', v.url,
                                               'kind', v.kind, 'duration', coalesce(v.duration, 10)) order by t.ord), '[]'::json)
      into v_items
      from unnest(coalesce(p.items, '{}'::uuid[])) with ordinality as t(vid, ord)
      join videos v on v.id = t.vid and v.owner_id = s.owner_id;
    v_name := p.name; v_pid := p.id;
  end if;
  v_version := left(md5(v_items::text || s.muted::text), 16);

  return json_build_object(
    'paired', true,
    'screen', json_build_object('id', s.id, 'name', s.name, 'muted', s.muted),
    'playlist', json_build_object('id', v_pid, 'name', v_name, 'version', v_version, 'items', v_items)
  );
end $$;
revoke all on function public.device_config(uuid, text) from public;
grant execute on function public.device_config(uuid, text) to anon, authenticated;
select 'v4 ok' as result;
