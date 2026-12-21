// Run from the project root with @electric-sql/pglite on NODE_PATH. No external database.
const { PGlite } = require('@electric-sql/pglite')
const assert = require('node:assert/strict')
const read = path => require('node:fs').readFileSync(path, 'utf8')
const db = new PGlite()
const exec = sql => db.exec(sql)
const rows = async sql => (await db.query(sql)).rows
const id = n => "'00000000-0000-4000-8000-" + String(n).padStart(12, '0') + "'"
const login = n => exec('set test.actor=' + id(n))
const link = (a,b,on=true) => exec(`select portal_assign(${id(a)},${id(b)},${on})`)
const pay = (n,value,v=0) => exec(`select portal_fee(${id(7)},${id(n)},${v},'payment',${value},current_date-1)`)
async function run() {
  const s = read('supabase_schema.sql')
  await exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select current_setting('test.actor')::uuid $$;`)
  await exec(s.slice(s.indexOf('CREATE OR REPLACE FUNCTION public.set_current_timestamp'),s.indexOf('CREATE INDEX')))
  await exec(s.slice(s.indexOf('ALTER TABLE public.website_config ENABLE'),s.indexOf('CREATE OR REPLACE FUNCTION public.queue_whatsapp')))
  await exec(read('supabase/migrations/20261219_portal.sql'))
  for (const [n,role] of ['admin','player','player','coach','parent','coach','parent'].entries()) {
    await exec(`insert into profiles(id,user_id,email,name,role) values(${id(n)},${id(n)},'t${n}@example.invalid','test','${role}')`)
  }
  await exec(`insert into payment_history(id,player_id,amount,billing_date,due_date,invoice_number)
    values(${id(7)},${id(1)},100,current_date-10,current_date-1,'test');
    insert into coach_feedback(id,player_id,coach_id,topic,feedback,goals_set,report_date)
    values(${id(15)},${id(1)},${id(3)},'training','test',array['goal'],current_date);
    insert into notifications(user_id,type,title,message,channel)
    select ${id(1)},'session_update','test','test','push' from generate_series(1,3); set role authenticated;`)
  await login(0)
  await link(4,1)
  await link(4,2)
  await link(3,1)
  await login(4)
  assert.equal((await rows("select * from profiles where role='player'")).length,2)
  assert.equal((await rows('select * from portal_coaches('+id(1)+')')).length,1)
  await assert.rejects(pay(8,50))
  await assert.rejects(link(4,1))
  await assert.rejects(exec(`select portal_fee(${id(7)},${id(10)},0,'reference')`))
  const status = async () => (await rows('select status from payment_history'))[0].status
  assert.equal(await status(),'pending')
  const mark = "update notifications set status='read',is_read=true where "
  assert.equal((await rows(mark+'id=(select id from notifications limit 1) returning id')).length,1)
  assert.equal((await rows(mark+'not is_read returning id')).length,2)
  for (const n of [5,6,2]) {
    await login(n)
    assert.equal((await rows('select * from payment_history')).length,0)
    await assert.rejects(pay(9,50))
  }
  await login(3)
  await assert.rejects(exec("update profiles set role='admin'"))
  assert.equal((await rows("select * from profiles where role='player'")).length,1)
  await exec(`select portal_alert(${id(1)},'session_update','Training','Tomorrow',array['email'])`)
  await assert.rejects(exec(`select portal_alert(${id(2)},'session_update','Training','Tomorrow',array['email'])`))
  await pay(9,40)
  await assert.rejects(pay(9,40))
  await assert.rejects(pay(12,61,1))
  assert.equal(await status(),'overdue')
  await exec(`select portal_fee(${id(7)},${id(11)},1,'deadline',null,current_date+2)`)
  await pay(12,60,2)
  await assert.rejects(exec('select portal_goal('+id(15)+',0,true)'))
  await login(1)
  await exec('select portal_goal('+id(15)+',0,true)')
  assert.deepEqual((await rows('select goals_completed from coach_feedback'))[0].goals_completed,[0])
  assert.equal(await status(),'paid')
  assert.equal((await rows('select * from fee_events')).length,3)
  await login(0)
  await link(3,1,false)
  await login(3)
  assert.equal((await rows('select * from fee_events')).length,0)
  console.log('Portal RLS, assignments, fees, history and notification tests passed')
}
run().catch(e => { console.error(e.message,e.position,e.query?.slice(e.position-60,+e.position+75)); process.exitCode=1 })
