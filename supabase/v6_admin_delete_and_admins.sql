-- v6: owner-only delete account + manage admins (already applied in Supabase on 2026-12-09)
create or replace function public.admin_delete_account(p_email text)
returns text[] language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_owner boolean; v_paths text[];
begin
  if not am_owner() then raise exception 'Only the owner can do this'; end if;
  select user_id, is_owner into v_user, v_owner from accounts where email = lower(trim(p_email));
  if v_user is null then raise exception 'Account not found.'; end if;
  if v_owner then raise exception 'Remove admin access from this account first.'; end if;
  select coalesce(array_agg(path) filter (where path is not null), '{}') into v_paths from videos where owner_id = v_user;
  delete from screens where owner_id = v_user;
  delete from playlists where owner_id = v_user;
  delete from videos where owner_id = v_user;
  delete from accounts where user_id = v_user; -- login stays (shared with LoyaltyGeeks), SignageGeeks access is gone
  return v_paths;
end $$;

create or replace function public.admin_set_owner(p_email text, p_owner boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_user uuid;
begin
  if not am_owner() then raise exception 'Only the owner can do this'; end if;
  select user_id into v_user from accounts where email = lower(trim(p_email));
  if v_user is null then raise exception 'No SignageGeeks account with that email yet. Create the login first, then add it again.'; end if;
  if not p_owner then
    if v_user = auth.uid() then raise exception 'You cannot remove yourself.'; end if;
    if (select count(*) from accounts where is_owner) <= 1 then raise exception 'There must be at least one admin.'; end if;
  end if;
  update accounts set is_owner = p_owner where user_id = v_user;
end $$;

revoke all on function public.admin_delete_account(text), public.admin_set_owner(text, boolean) from public, anon;
grant execute on function public.admin_delete_account(text), public.admin_set_owner(text, boolean) to authenticated;

drop policy if exists "admin delete any video" on storage.objects;
create policy "admin delete any video" on storage.objects for delete to authenticated
  using (bucket_id = 'videos' and public.am_owner());
