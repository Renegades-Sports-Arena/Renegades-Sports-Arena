// Local assets, no outbound requests. Supabase and third-party scripts are simulated.
const {chromium}=require('playwright-core')
const fs=require('node:fs'), path=require('node:path')
const widths=[320,360,375,390,402,430,768,1024,1440]
const failures=new Set()
function mock(){
  const user={id:'member',email:'member@example.invalid'}
  const role=localStorage.role
  const profiles=['player','parent','coach','admin'].map(role=>({id:role,user_id:role,name:role,email:user.email,role}))
  const tables={admins:[{role:'super_admin'}],profiles,parent_student_relations:[{parent_id:'parent',player_id:'player',active:true}],
    offers:[{id:'offer',title:'Test camp',description:'Example',category:'Summer camp',position:'Home',starts:'2020-01-01',ends:'2099-01-01',state:'Active',priority:1}]}
  function query(table){
    if(role!=='admin'&&table==='coupon_codes')throw Error('Private coupon table requested')
    let list=tables[table]||[],single=false
    const q=new Proxy({}, {get:(_,key)=>{
      if(key==='then')return cb=>cb({data:single?list[0]||null:list,error:null})
      return (...args)=>{
        if(key==='single'||key==='maybeSingle')single=true
        if(key==='eq'&&table==='profiles')list=list.filter(r=>r[args[0]]===(args[0]==='user_id'?role:args[1]))
        return q
      }
    }})
    return q
  }
  window.authCalls=[]
  window.supabase={createClient:()=>({auth:{getUser:async()=>({data:{user}}),getSession:async()=>({data:{session:role?{user}:null}}),
    onAuthStateChange(){},signInWithPassword:async()=>({data:{user}}),
    signUp:async input=>{window.authCalls.push(input.options.data.academy_signup_role);return {data:{session:null}}},
    resend:async input=>{window.authCalls.push(input.type);return {}},
    resetPasswordForEmail:async()=>{window.authCalls.push('recover');return {}}},storage:{from:()=>({list:async()=>({data:[]})})},
    from:query,rpc:async name=>({data:name==='member_directory'?profiles.map(p=>({...p,email:'verylongmemberaddress'.repeat(3)+'@example.invalid',account_status:'unverified'})):[]}),channel:()=>query('channel'),removeChannel(){}})}
  window.Chart=class {destroy(){}}
}
async function run(){
 const server=require('node:http').createServer((req,res)=>{
   const uri=new URL(req.url,'http://localhost').pathname
   const file=path.resolve('.'+(uri==='/'?'/index.html':uri))
   if(!file.startsWith(process.cwd()+path.sep)||!/^\/(assets\/|[a-z_]+\.html$|sw\.js$)/.test(uri==='/'?'/index.html':uri)||!fs.existsSync(file)){res.writeHead(404);res.end();return}
   res.setHeader('Content-Type',({'.js':'application/javascript','.html':'text/html','.css':'text/css'})[path.extname(file)]||'application/octet-stream')
   fs.createReadStream(file).pipe(res)
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 server.unref()
 const origin='http://127.0.0.1:'+server.address().port
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try {
 for(const [file,role] of [['index',''],['queens',''],['offers',''],['portal',''],['portal','player'],['portal','parent'],['portal','coach'],['admin','admin'],['health_check','']]){
  const page=await browser.newPage()
  const fail=m=>failures.add(file+' '+role+' '+m)
  page.on('pageerror',e=>fail(e.message))
  page.on('console',m=>{if(m.type()==='error')fail(m.text().slice(0,150))})
  page.on('response',r=>{if(r.status()>=400)fail(new URL(r.url()).pathname)})
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.origin!==origin)return route.fulfill({status:200,body:'',contentType:route.request().resourceType()==='script'?'application/javascript':'text/css'})
    const f=path.resolve('.'+decodeURIComponent(url.pathname))
    return f.startsWith(process.cwd()+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile()?route.fulfill({path:f}):route.fulfill({status:404})
  })
  await page.addInitScript(r=>localStorage.role=r,role)
  await page.addInitScript(mock)
  await page.goto(origin+'/'+file+'.html',{waitUntil:'domcontentloaded'})
  await page.waitForTimeout(450)
  if(file==='index'){
    const result=await page.evaluate(async()=>{
      const calls=[]
      const original=window.supabaseClient.rpc
      window.supabaseClient.rpc=async (name,args)=>{
        if(!['place_kit','submit_entry'].includes(name))return original(name,args)
        calls.push([name,args.coupon])
        return {data:name==='place_kit'?{amount:81,reference:'TEST'}:'TEST'}
      }
      const field=id=>document.getElementById(id)
      window.openCheckoutModal('bat','Test',100,'assets/images/logo.jpg')
      field('checkoutName').value='Test'
      field('checkoutEmail').value='test@example.invalid'
      field('checkoutPhone').value='1234567890'
      field('checkoutCoupon').value=' save '
      field('checkoutForm').dispatchEvent(new Event('submit',{cancelable:true}))
      await new Promise(resolve=>setTimeout(resolve,20))
      const price=field('checkoutPaymentAmount').textContent
      field('closeCheckoutModal').click()
      field('regTournamentId').value='1'
      field('regCouponCode').value=' camp '
      field('btnSimulatePayment').click()
      await new Promise(resolve=>setTimeout(resolve,20))
      window.supabaseClient.rpc=original
      return {calls,price}
    })
    if(JSON.stringify(result.calls)!==JSON.stringify([['place_kit','SAVE'],['submit_entry','CAMP']])||result.price!=='INR 81')fail('coupon submission '+JSON.stringify(result))
  }
  if(file==='portal'&&!role){
    const calls=await page.evaluate(async()=>{
      for(const role of ['player','parent','coach']){
        switchAuthTab('signup')
        const form=document.getElementById('signupForm')
        form.elements.email.value='test@example.invalid'
        form.elements.fullName.value='Test'
        form.elements.password.value='qa-only-1234'
        form.elements.role.value=role
        form.requestSubmit()
        await new Promise(resolve=>setTimeout(resolve,10))
      }
      document.getElementById('resendForm').requestSubmit()
      switchAuthTab('forgot')
      document.getElementById('forgotEmail').value='test@example.invalid'
      document.getElementById('forgotForm').requestSubmit()
      await new Promise(resolve=>setTimeout(resolve,10))
      switchAuthTab('signup')
      return window.authCalls
    })
    if(calls.join()!=='player,parent,coach,signup,recover')fail('auth calls '+calls.join())
  }
  await page.evaluate(()=>{if(document.documentElement.dataset.theme!=='dark')document.querySelector('.theme-toggle').click()})
  if(!await page.locator('#academySky').isVisible())fail('sky hidden')
  const tabs=file==='admin'?await page.locator('.menu-item').count():0
  if(tabs)for(let i=0;i<tabs;i++)await page.locator('.menu-item').nth(i).evaluate(b=>b.click())
  if(tabs){
    await page.locator('[data-target-tab="offers-tab"]').evaluate(b=>b.click())
    await page.evaluate(()=>{const f=document.querySelector('#offerManager form');f.elements.title.value='Camp';f.elements.description.value='Practice';document.querySelector('#offerManager>button').click()})
    if(!await page.locator('#offerManager .rsa-story').count())fail('preview missing')
  }
  if(file==='portal'&&role&&!await page.locator('#'+role+'Portal').isVisible())fail('dashboard missing')
  if(file==='offers'&&!await page.locator('.rsa-story').count())fail('no story')
  if(file==='portal'&&role){
    await page.evaluate(async()=>{
      currentUser=null;
      document.getElementById('loginEmail').value='test@example.invalid'
      document.getElementById('loginPassword').value='qa-only'
      await handleSignInSubmit({preventDefault(){},target:document.getElementById('signInForm')})
    })
    if(await page.evaluate(()=>currentUser?.role)!==role)fail('sign in failed')
  }
  for(const width of widths){
    await page.setViewportSize({width,height:844})
    for(const theme of ['dark','light']){
      const overflow=await page.evaluate(t=>{
        document.documentElement.dataset.theme=t
        return document.documentElement.scrollWidth-innerWidth
      },theme)
      if(overflow>1)fail('overflow '+width+' '+overflow)
    }
  }
  console.log(file,role,tabs)
  await page.close()
 }
 }finally{await browser.close();server.close()}
 console.log([...failures])
 if(failures.size)process.exitCode=1
}
run().catch(e=>{console.error(e.message);process.exitCode=1})