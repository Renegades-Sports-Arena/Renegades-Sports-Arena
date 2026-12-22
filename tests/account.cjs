// Run the real edge handler in a local harness with no network or credentials.
const vm=require('node:vm'),assert=require('node:assert/strict')
const source=require('fs').readFileSync('supabase/functions/academy-account/index.ts','utf8')
const js=source.replace('status: number, message: string','status, message')
let handler,admin=false,profile,created=0
const url='https://xucrozyigmtkmabvfeba.supabase.co'
vm.runInNewContext(js,{
  Response,crypto, Deno:{serve:f=>handler=f,env:{get:k=>k==='SUPABASE_URL'?url:'fixture'}},
  fetch:async (address,options)=>{
    assert.ok(address.startsWith(url+'/'))
    if(address.endsWith('/is_admin'))return Response.json(admin)
    if(address.endsWith('/admin/users')){
      created++
      const body=JSON.parse(options.body)
      assert.equal(body.app_metadata.academy_role,profile)
      assert.equal(body.user_metadata.role,undefined)
      assert.equal(body.email_confirm,false)
      return Response.json({id:'member'})
    }
    assert.ok(address.endsWith('user_id=eq.member'))
    return Response.json([{role:profile}])
  }
})
async function test(){
 const call=async role=>(await handler(new Request(url,{method:'POST',headers:{authorization:'Bearer fixture'},
   body:JSON.stringify({name:'Member',email:'test@example.invalid',role})}))).status
 assert.equal(await call('parent'),403)
 admin=true
 for(const role of ['admin','super_admin'])assert.equal(await call(role),400)
 assert.equal(created,0)
 for(profile of ['player','parent','coach'])assert.equal(await call(profile),201)
 assert.equal(created,3)
 console.log('Account role checks and profile verification passed with mocked Auth')
}
test().catch(e=>{console.error(e.message);process.exitCode=1})
