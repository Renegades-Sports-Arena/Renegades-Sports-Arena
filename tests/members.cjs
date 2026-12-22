// Isolated V2 fixture. No network, existing accounts or production credentials.
const {PGlite}=require('@electric-sql/pglite')
const assert=require('node:assert/strict')
const db=new PGlite()
const run=q=>db.exec(q)
const one=async q=>(await db.query(q)).rows[0]
const id=n=>"'00000000-0000-4000-8000-"+String(n).padStart(12,'0')+"'"
const login=n=>run('set role authenticated;set test.actor='+id(n))
async function test(){
  await run(`create role anon; create role authenticated;
    create schema auth; grant usage on schema auth to authenticated;
    create table auth.users(id uuid primary key,email text,raw_app_meta_data jsonb,raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select current_setting('test.actor',true)::uuid $$;
    create table profiles(id uuid default gen_random_uuid() primary key,user_id uuid unique references auth.users,
      email text unique not null,name text not null,role text not null,phone text,avatar_url text);
    create table admins(id uuid,email text);
    create table coach_student_relations(coach_id uuid,player_id uuid,active boolean);
    create table session_plans(title text);create table announcements(title text);
    create function current_user_profile_id() returns uuid language sql security definer as $$select id from public.profiles where user_id=auth.uid()$$;
    create function is_admin() returns boolean language sql security definer as $$select exists(select from public.admins where id=auth.uid())$$;
    create function handle_new_user() returns trigger language plpgsql as $$begin return new;end$$;
    create trigger academy_signup after insert on auth.users for each row execute function handle_new_user();
    insert into auth.users values(${id(1)},'admin@example.invalid','{}','{}');
    insert into admins values(${id(1)},'admin@example.invalid');
    insert into profiles(user_id,name,email,role) values(${id(1)},'Head','admin@example.invalid','admin');
    alter table profiles enable row level security;
    create policy profile_read on profiles for select using(is_admin() or user_id=auth.uid());
    alter table session_plans enable row level security;
    create policy staff on session_plans for insert with check(true);
    grant insert on session_plans to authenticated;
    grant select on profiles to authenticated;`)
  await run(require('fs').readFileSync('supabase/migrations/20261223_member_access.sql','utf8'))
  await run(`alter table auth.users add email_confirmed_at timestamptz,add banned_until timestamptz;
    create table "Players"(player_id text,full_name text,email text,phone text,batch text,status text,created_at timestamptz not null);`)
  await run(require('fs').readFileSync('supabase/migrations/20261224_player_sync.sql','utf8'))
  for(const [i,role] of ['player','parent','coach','admin'].entries()){
    await run(`insert into auth.users values(${id(i+2)},'${i}@example.invalid','{}','{"academy_signup_role":"${role}","name":"Test"}')`)
  }
  await run(`insert into auth.users values(${id(6)},'issued@example.invalid','{"academy_role":"coach"}','{}')`)
  assert.equal((await one("select count(*) n from profiles where role='admin'")).n,1)
  assert.equal((await one("select count(*) n from profiles where role='coach'")).n,2)
  assert.equal((await one('select status from "Players"')).status,'unverified')
  await run(`update auth.users set email_confirmed_at=now() where id=${id(2)}`)
  assert.equal((await one('select status from "Players"')).status,'active')
  const student=(await one("select id from profiles where role='player'")).id
  const action=op=>run(`select manage_member('${student}','${op}','Edited','1234','Morning')`)
  for(const [i,role] of ['player','parent','coach'].entries()){
    await login(i+2)
    assert.equal((await one('select role from profiles')).role,role)
    assert.equal((await one('select count(*) n from member_directory()')).n,0)
    assert.equal((await one('select count(*) n from "Players"')).n,0)
    await assert.rejects(action('remove'))
    await assert.rejects(run("insert into session_plans values('unexpected')"))
  }
  await run(`reset role;insert into coach_student_relations select id,'${student}',true from profiles where user_id=${id(4)}`)
  await login(4)
  await run("insert into session_plans values('assigned')")
  await login(1)
  await assert.rejects(run("select manage_member(current_user_profile_id(),'remove')"))
  await action('edit')
  assert.equal((await one(`select batch_name from profiles where id='${student}'`)).batch_name,'Morning')
  await action('remove')
  assert.equal((await one('select status from "Players"')).status,'removed')
  assert.equal((await one(`select account_status from member_directory() where id='${student}'`)).account_status,'removed')
  await login(2)
  assert.equal((await one('select current_user_profile_id() id')).id,null)
  await login(1)
  await action('restore')
  await login(2)
  assert.equal((await one('select current_user_profile_id() id')).id,student)
  console.log('V2 registration, role limits, staff publishing, edits, head protection and reversible removal passed')
}
test().catch(e=>{console.error(e.message,e.where);process.exitCode=1})
