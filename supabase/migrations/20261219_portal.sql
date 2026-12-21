-- Apply once after backup and staging validation against the UUID portal schema.
begin;
set local lock_timeout = '4s';
alter table public.profiles add column portal_revision int generated always as (1) stored;
create table if not exists public.coach_student_relations(
  id uuid primary key default gen_random_uuid(), coach_id uuid not null references public.profiles(id),
  player_id uuid not null references public.profiles(id), unique(coach_id,player_id)
);
alter table public.coach_student_relations enable row level security;
grant select on public.coach_student_relations to authenticated;
create policy assigned_roster on public.coach_student_relations for select to authenticated
 using(public.is_admin() or coach_id=public.current_user_profile_id());
alter table public.parent_student_relations add column active boolean not null default true;
alter table public.coach_student_relations add column active boolean not null default true;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles(user_id,email,name,role,avatar_url)
  values(new.id,new.email,coalesce(nullif(trim(new.raw_user_meta_data->>'name'),''),'New member'),
    case when new.raw_user_meta_data->>'role'='parent' then 'parent' else 'player' end,null)
  on conflict do nothing;
  return new;
end $$;

revoke insert,update,delete,truncate on public.profiles from public,anon,authenticated;
grant update(name,phone,bio,age,school,avatar_url) on public.profiles to authenticated;
create or replace function public.is_assigned_coach(player_profile_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from public.coach_student_relations r join public.profiles c on c.id=r.coach_id
    where c.user_id=auth.uid() and c.role='coach' and r.active and r.player_id=player_profile_id)
$$;
create or replace function public.is_linked_parent(player_profile_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select from public.parent_student_relations r join public.profiles p on p.id=r.parent_id
    where p.user_id=auth.uid() and p.role='parent' and r.active and r.player_id=player_profile_id)
$$;

create policy profile_scope on public.profiles as restrictive for select using
 (user_id=auth.uid() or public.is_admin() or public.is_assigned_coach(id) or public.is_linked_parent(id));
create policy profile_edit on public.profiles as restrictive for update using
 (user_id=auth.uid() or public.is_admin());
create policy active_parent on public.parent_student_relations as restrictive for select using
 (public.is_admin() or (active and parent_id=public.current_user_profile_id()));
create policy active_coach on public.coach_student_relations as restrictive for select using
 (public.is_admin() or (active and coach_id=public.current_user_profile_id()));
revoke insert,update,delete,truncate on public.parent_student_relations,public.coach_student_relations from public,anon,authenticated;

create function public.portal_assign(member uuid, student uuid, enabled boolean)
returns void language plpgsql security definer set search_path='' as $$
declare kind text;
begin
  if public.is_admin() is not true then raise exception 'Administrator required'; end if;
  select role into kind from public.profiles where id=member;
  if not exists(select from public.profiles where id=student and role='player') then raise exception 'Select a player'; end if;
  if kind='parent' then
    insert into public.parent_student_relations(parent_id,player_id,active) values(member,student,enabled)
      on conflict(parent_id,player_id) do update set active=excluded.active;
  elsif kind='coach' then
    insert into public.coach_student_relations(coach_id,player_id,active) values(member,student,enabled)
      on conflict(coach_id,player_id) do update set active=excluded.active;
  else raise exception 'Select a coach or parent'; end if;
end $$;

create function public.portal_coaches(student uuid) returns table(name text)
language sql stable security definer set search_path='' as $$
  select p.name from public.profiles p join public.coach_student_relations r on r.coach_id=p.id
    where r.active and r.player_id=student and p.role='coach'
      and (public.current_user_profile_id()=student or public.is_linked_parent(student) or public.is_admin())
$$;

do $$
declare t text; f regprocedure;
begin
  foreach t in array array['attendance','performance_reports','coach_feedback','certificates',
    'analytics','attendance_reports','player_statistics','payment_history'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('create policy roster on public.%I as restrictive for all using
      (public.is_admin() or public.is_assigned_coach(player_id) or public.is_linked_parent(player_id)
       or player_id=public.current_user_profile_id()) with check
      (public.is_admin() or public.is_assigned_coach(player_id))',t);
  end loop;
  for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace
    and proname in ('submit_coach_evaluation','queue_whatsapp_notification','queue_email_notification') loop
    execute format('revoke execute on function %s from public,anon,authenticated',f);
  end loop;
end $$;
create policy assigned_fees on public.payment_history for select using(public.is_assigned_coach(player_id));
revoke insert,update,delete,truncate on public.payment_history from public,anon,authenticated;
create policy pending_orders on public.shop_orders as restrictive for insert
 with check (status='pending_payment' or public.is_admin());
create policy pending_entries on public.registrations as restrictive for insert
 with check (payment_status='pending' or public.is_admin());
create policy notification_target on public.notifications as restrictive for insert with check
 (public.is_admin() or user_id=public.current_user_profile_id() or public.is_assigned_coach(user_id));
revoke update on public.notifications from public,anon,authenticated;
grant update(status,is_read) on public.notifications to authenticated;
create policy family_read on public.notifications for update using(public.is_linked_parent(user_id))
 with check(public.is_linked_parent(user_id) and is_read and status='read');

alter table public.payment_history add column fee_revision integer not null default 0;
create table public.fee_events(
 id uuid primary key, invoice uuid not null references public.payment_history(id),
 actor uuid not null references public.profiles(id),
 kind text not null check(kind in ('payment','deadline')),
 amount numeric(14,2), event_date date not null, previous_due date,
 recorded_at timestamptz not null default now()
);
create index fee_events_invoice on public.fee_events(invoice);
alter table public.fee_events enable row level security;
revoke all on public.fee_events from public,anon,authenticated;
grant select on public.fee_events to authenticated;
create policy fee_history on public.fee_events for select to authenticated using
 (exists(select from public.payment_history h where h.id=invoice));

create function public.portal_fee(invoice_id uuid, request_id uuid, revision integer, action text,
  value numeric default null, day date default null)
returns void language plpgsql security definer set search_path='' as $$
declare h public.payment_history; total numeric; today date := (now() at time zone 'Asia/Kolkata')::date;
  actor_id uuid := public.current_user_profile_id();
begin
  select * into h from public.payment_history where id=invoice_id for update;
  if not found or actor_id is null or h.status='paid' or h.fee_revision is distinct from revision then
    raise exception 'Invoice unavailable or changed. Refresh and check payment history.'; end if;
  if public.is_assigned_coach(h.player_id) is not true or day is null or not isfinite(day)
    or day<h.billing_date then raise exception 'Check assignment and date'; end if;
  if action='deadline' then
    insert into public.fee_events(id,invoice,actor,kind,event_date,previous_due)
      values(request_id,h.id,actor_id,action,day,h.due_date);
    update public.payment_history set due_date=day,fee_revision=revision+1,
      status=case when day<today then 'overdue' else 'pending' end where id=h.id;
  elsif action='payment' then
    select coalesce(sum(amount),0) into total from public.fee_events where invoice=h.id and kind='payment';
    if day>today or value is null or value<=0 or round(value,2)<>value or total+value>h.amount then
      raise exception 'Check payment date and remaining balance'; end if;
    insert into public.fee_events(id,invoice,actor,kind,event_date,amount)
      values(request_id,h.id,actor_id,action,day,value);
    update public.payment_history set fee_revision=revision+1,
      status=case when total+value=h.amount then 'paid' when due_date<today then 'overdue' else 'pending' end where id=h.id;
  else raise exception 'Unknown fee action'; end if;
end $$;
revoke execute on function public.portal_fee, public.portal_assign, public.portal_coaches from public,anon;
grant execute on function public.portal_fee, public.portal_assign, public.portal_coaches to authenticated;
create function public.portal_goal(feedback_id uuid,goal_index int,completed boolean)
returns void language plpgsql security definer set search_path='' as $$
declare goals jsonb; done jsonb;
begin
  select to_jsonb(goals_set),coalesce(to_jsonb(goals_completed),'[]'::jsonb) into goals,done
    from public.coach_feedback where id=feedback_id and player_id=public.current_user_profile_id() for update;
  if not found or goal_index is null or goal_index<0 or goal_index>=coalesce(jsonb_array_length(goals),0)
    or completed is null then raise exception 'Unknown goal'; end if;
  select coalesce(jsonb_agg(x),'[]'::jsonb) into done from jsonb_array_elements(done) x where x<>to_jsonb(goal_index);
  if completed then done:=done||to_jsonb(goal_index); end if;
  update public.coach_feedback set goals_completed=(jsonb_populate_record(null::public.coach_feedback,
    jsonb_build_object('goals_completed',done))).goals_completed where id=feedback_id;
end $$;
revoke execute on function public.portal_goal from public,anon;
grant execute on function public.portal_goal to authenticated;
create function public.portal_alert(student uuid, kind text, subject text, body text, channels text[])
returns void language plpgsql security definer set search_path='' as $$
declare recipient public.profiles; vars jsonb;
begin
  if public.is_assigned_coach(student) is not true or coalesce(cardinality(channels),0)=0
    or not channels <@ array['whatsapp','email','push'] or length(trim(subject)) not between 1 and 150
    or length(trim(body)) not between 1 and 2000 then raise exception 'Invalid alert or assignment'; end if;
  select * into strict recipient from public.profiles where id=student and role='player';
  vars:=jsonb_build_object('message',body,'name',recipient.name);
  insert into public.notifications(user_id,type,title,message,channel)
    select student,kind,subject,body,c from (select distinct unnest(channels) c) x;
  if 'whatsapp'=any(channels) then
    insert into public.whatsapp_queue(recipient_phone,template_name,variables)
      values(nullif(trim(recipient.phone),''),kind,vars);
  end if;
  if 'email'=any(channels) then
    insert into public.email_queue(recipient_email,template_name,subject,variables)
      values(recipient.email,kind,subject,vars);
  end if;
end $$;
revoke execute on function public.portal_alert from public,anon;
grant execute on function public.portal_alert to authenticated;
commit;
