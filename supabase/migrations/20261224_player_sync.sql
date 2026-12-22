begin;
set local lock_timeout='4s';
lock table public.profiles in share row exclusive mode;
lock table public."Players" in access exclusive mode;
do $$ begin
 if exists(select from public."Players") then raise exception 'Existing academy rows require manual mapping'; end if;
end $$;
alter table public."Players" add column profile_id uuid not null unique references public.profiles(id);
alter table public."Players" enable row level security;
revoke all on public."Players" from public,anon,authenticated;
grant select on public."Players" to authenticated;
create policy academy_directory_read on public."Players" for select to authenticated using(public.is_admin());

create function public.member_directory()
returns table(id uuid,user_id uuid,name text,email text,role text,phone text,batch_name text,account_status text)
language sql stable security definer set search_path='' as $$
 select p.id,p.user_id,p.name::text,p.email::text,p.role::text,p.phone::text,p.batch_name,
 case when r.member is not null then 'removed'
 when u.id is null then 'unlinked'
 when u.banned_until>now() then 'disabled'
 when u.email_confirmed_at is null then 'unverified' else 'active' end
 from public.profiles p left join auth.users u on u.id=p.user_id
 left join public.removed_members r on r.member=p.id
 where public.is_admin() order by p.name,p.id
$$;
revoke all on function public.member_directory() from public,anon;
grant execute on function public.member_directory() to authenticated;

create function public.sync_academy_player(pid uuid) returns void
language sql security definer set search_path='' as $$
 insert into public."Players"(profile_id,player_id,full_name,email,phone,batch,status,created_at)
 select p.id,p.id::text,p.name,p.email,p.phone,p.batch_name,
 case when p.role<>'player' or p.user_id is null then 'removed'
 when u.banned_until>now() then 'disabled'
 when u.email_confirmed_at is null then 'unverified' else 'active' end,now()
 from public.profiles p left join auth.users u on u.id=p.user_id
 where p.id=pid and (p.role='player' or exists(select from public."Players" where profile_id=pid))
 on conflict(profile_id) do update set full_name=excluded.full_name,email=excluded.email,
 phone=excluded.phone,batch=excluded.batch,status=excluded.status
$$;
revoke all on function public.sync_academy_player(uuid) from public,anon,authenticated;
create function public.academy_profile_changed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform public.sync_academy_player(new.id);
 return new;
end $$;
create trigger academy_profile_changed after insert or update of user_id,name,email,phone,batch_name,role
 on public.profiles for each row execute function public.academy_profile_changed();
create function public.academy_identity_changed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.email is distinct from old.email and new.email is not null then
  update public.profiles set email=new.email where user_id=new.id;
 end if;
 perform public.sync_academy_player(p.id) from public.profiles p where p.user_id=new.id and p.role='player';
 return new;
end $$;
create trigger academy_identity_changed after update of email,email_confirmed_at,banned_until on auth.users
 for each row execute function public.academy_identity_changed();
revoke all on function public.academy_profile_changed(), public.academy_identity_changed() from public,anon,authenticated;
do $$ begin
 perform public.sync_academy_player(p.id) from public.profiles p where p.role='player';
 if (select count(*) from public."Players")<>(select count(*) from public.profiles where role='player')
 then raise exception 'Student count mismatch'; end if;
end $$;
commit;
