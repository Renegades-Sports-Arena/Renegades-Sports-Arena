-- Additive V2 update for xucrozyigmtkmabvfeba. No existing account is removed.
begin;
set local lock_timeout='4s';
do $$ begin
 if not exists(select from pg_trigger where tgname='academy_signup' and tgrelid='auth.users'::regclass
   and tgfoid='public.handle_new_user()'::regprocedure and tgenabled='O')
 or exists(select from pg_attribute where attrelid='public.profiles'::regclass and attname='user_id' and attnotnull)
 then raise exception 'Unexpected identity schema'; end if;
end $$;

-- Require an active roster before a self-registered coach can publish academy content.
create function public.can_publish_training() returns boolean language sql stable security definer set search_path='' as $$
 select public.is_admin() or exists(select from public.coach_student_relations r
 join public.profiles c on c.id=r.coach_id join public.profiles s on s.id=r.player_id
 where c.user_id=auth.uid() and c.role='coach' and r.active and s.user_id is not null and s.role='player')
$$;
revoke all on function public.can_publish_training() from public,anon;
grant execute on function public.can_publish_training() to authenticated;
create policy scheduled_staff on public.session_plans as restrictive for insert to authenticated
 with check(public.can_publish_training());
create policy notice_staff on public.announcements as restrictive for insert to authenticated
 with check(public.can_publish_training());

-- Public metadata is consumed only on insertion. Neither metadata edits nor duplicate emails change a role.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path='' as $$
declare kind text:=coalesce(new.raw_app_meta_data->>'academy_role',new.raw_user_meta_data->>'academy_signup_role');
begin
 if new.email is null or kind is null or kind not in ('player','parent','coach') then return new; end if;
 insert into public.profiles(user_id,email,name,role,avatar_url) values(new.id,new.email,
   coalesce(nullif(left(trim(new.raw_user_meta_data->>'name'),100),''),'Academy member'),kind,null);
 return new;
end $$;

-- Reversible removal from the academy only. Keep the identity and all business links for restoration.
alter table public.profiles add column batch_name text check(length(batch_name)<=80);
create table public.removed_members(
 member uuid primary key references public.profiles(id),
 identity_id uuid unique not null references auth.users(id),
 removed_by uuid not null references public.profiles(id),
 removed_at timestamptz not null default now()
);
alter table public.removed_members enable row level security;
revoke all on public.removed_members from public,anon,authenticated;
grant select on public.removed_members to authenticated;
create policy head_removals on public.removed_members for select to authenticated using(public.is_admin());
create policy current_members on public.profiles as restrictive for select using(user_id is not null or public.is_admin());
create function public.manage_member(member_id uuid,operation text,display_name text default null,
 phone_number text default null,batch text default null) returns void
language plpgsql security definer set search_path='' as $$
declare p public.profiles; uid uuid;
begin
 if public.is_admin() is not true then raise exception 'Head Coach required'; end if;
 select * into strict p from public.profiles where id=member_id for update;
 if p.role not in ('player','parent','coach') or p.id=public.current_user_profile_id()
 or exists(select from public.admins where id=p.user_id or lower(email)=lower(p.email))
 then raise exception 'Protected account'; end if;
 if operation='edit' and p.user_id is not null then
   if coalesce(length(trim(display_name)),0) not between 1 and 100 or length(phone_number)>30 then raise exception 'Check name and phone'; end if;
   update public.profiles set name=trim(display_name),phone=nullif(trim(phone_number),''),
     batch_name=case when role='player' then nullif(trim(batch),'') else batch_name end where id=p.id;
 elsif operation='remove' and p.user_id is not null then
   insert into public.removed_members(member,identity_id,removed_by) values(p.id,p.user_id,public.current_user_profile_id());
   update public.profiles set user_id=null where id=p.id;
 elsif operation='restore' and p.user_id is null then
   select identity_id into strict uid from public.removed_members where member=p.id;
   if exists(select from public.admins where id=uid) then raise exception 'Protected identity'; end if;
   update public.profiles set user_id=uid where id=p.id;
   delete from public.removed_members where member=p.id;
 else raise exception 'Check account status and refresh'; end if;
end $$;
revoke all on function public.manage_member from public,anon;
grant execute on function public.manage_member to authenticated;
notify pgrst,'reload schema';
commit;
