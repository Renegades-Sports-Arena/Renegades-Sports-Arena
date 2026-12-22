(() => {
  const client = () => window.supabaseClient;
  const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata'}).format(new Date());
  const el = (tag,text='') => {
    const node=document.createElement(tag);
    node.textContent=text;
    return node;
  };
  const get=id=>document.getElementById(id);
  function safe(value) {
    if(!value) return null;
    const url=new URL(value,location.href);
    if(url.protocol!=='https:' && url.origin!==location.origin) throw Error('Use HTTPS or a site link.');
    if(!['http:','https:'].includes(url.protocol)) throw Error('Invalid destination.');
    return url.href;
  }
  function story(row) {
    const article=el('article');
    article.className='rsa-story';
    if(row.image) {
      const image=el('img');
      image.alt=''; image.loading='lazy'; image.src=safe(row.image);
      article.append(image);
    }
    article.append(el('strong',[row.category,row.discount].filter(Boolean).join(' / ')),
      el('h3',row.title),el('p',row.description),el('p','Through '+row.ends));
    if(row.cta && row.destination) {
      const link=el('a',row.cta);
      link.href=safe(row.destination);
      article.append(link);
    }
    return article;
  }
  async function publish() {
    const areas=[...document.querySelectorAll('[data-offers]')];
    if(!areas.length) return;
    try {
      const {data,error}=await client().from('offers').select('*').eq('state','Active')
        .lte('starts',today()).gte('ends',today()).order('priority',{ascending:false});
      if(error) throw error;
      for(const area of areas) {
        const all=area.dataset.offers==='Directory';
        const rows=data.filter(r=>r.state==='Active' && r.starts<=today() && r.ends>=today() && (all||r.position===area.dataset.offers));
        area.replaceChildren();
        area.hidden=!all&&!rows.length;
        if(!all && rows.length) area.append(el('h2','Offers & announcements'));
        if(all&&!rows.length) area.textContent='No current announcements.';
        rows.forEach(row=>area.append(story(row)));
        if(!all && rows.length) {
          const more=el('a','All academy updates');
          more.href='offers.html';area.append(more);
        }
      }
    } catch(e) {
      console.error('Academy updates unavailable',e.message);
      for(const a of areas) a.replaceChildren(el('p','Updates unavailable. Please try again later.'));
    }
  }
  if(document.querySelector('[data-offers]')) {
    document.addEventListener('DOMContentLoaded',publish);
    setInterval(publish,300000);
  }
  function button(text,action) {
    const b=el('button',text);
    b.type='button';
    b.onclick=async()=>{
      b.disabled=true;
      try {await action();} catch(e){alert(e.message);} finally {b.disabled=false;}
    };
    return b;
  }
  function editor(root,fields,title,save) {
    const form=el('form'),note=el('p');
    note.role='status';
    for(const [key,label,type='text',optional=false] of fields) {
      const wrap=el('label',label);
      const field=el(Array.isArray(type)?'select':type==='textarea'?'textarea':'input');
      if(Array.isArray(type)) type.forEach(t=>field.add(new Option(t,t)));
      else if(type!=='textarea') field.type=type;
      if(type==='date') field.defaultValue=today();
      if(type==='number') field.step='0.01';
      field.name=key; field.required=!optional;
      wrap.append(field);form.append(wrap);
    }
    const submit=el('button',title);
    form.append(submit);root.append(form,note);
    form.onsubmit=async e=>{
      e.preventDefault();submit.disabled=true;note.textContent='Saving...';
      try {
        const data=Object.fromEntries(new FormData(form));
        note.textContent=await save(data)||'Saved.';
        form.reset();
      } catch(err){note.textContent=err.message;}
      finally {submit.disabled=false;}
    };
    return form;
  }
  function offers(){
    const root=get('offerManager'), preview=el('div'),list=el('div');
    let id=null;
    const fields=[
      ['title','Title'],['description','Description','textarea'],['image','Banner URL','text',true],
      ['category','Type',['Offer','Summer camp','Admissions','Cricket coaching','Tournament or event','Academy news']],
      ['discount','Discount details','text',true],['starts','First day','date'],['ends','Last day (inclusive)','date'],
      ['state','Publication',['Draft','Active','Inactive','Archived']],['position','Display',['Home','Top','Directory']],
      ['priority','Priority (highest first)','number'],['cta','Link label','text',true],['destination','Destination','text',true]
    ];
    function check(row){
      for(const k of ['image','cta','destination']) row[k]=row[k].trim()||null;
      if(!!row.cta!==!!row.destination) throw Error('Enter both link fields or leave both empty.');
      safe(row.image);safe(row.destination);
      if(row.ends<row.starts) throw Error('Check offer dates.');
      return row;
    }
    const form=editor(root,fields,'Save announcement',async row=>{
      check(row);
      const table=client().from('offers');
      await resultOf((id?table.update(row).eq('id',id):table.insert(row)).select('id').single());
      id=null;preview.replaceChildren();await load();
    });
    form.elements.priority.defaultValue='0';form.elements.priority.step='1';
    root.append(button('Preview',()=>{
      if(form.reportValidity()) preview.replaceChildren(story(check(Object.fromEntries(new FormData(form)))));
    }),button('New announcement',()=>{id=null;form.reset();preview.replaceChildren();}),preview,list);
    async function load(){
      list.textContent='Loading...';
      try {
        const rows=await resultOf(client().from('offers').select('*').order('priority',{ascending:false}));
        list.textContent=rows.length?'':'No announcements yet.';
        for(const row of rows) {
          const item=el('article');
          const expired=row.ends<today()&&row.state!=='Archived';
          item.append(el('h3',row.title+' / '+(expired?'Expired':row.state)),button('Edit',()=>{
            id=row.id;
            for(const [key] of fields) form.elements[key].value=row[key]??'';
            preview.replaceChildren();form.elements.title.focus();
          }));
          for(const state of ['Active','Inactive','Archived'].filter(s=>s!==row.state&&!(expired&&s==='Active'))) {
            item.append(button(({Active:'Activate',Inactive:'Deactivate',Archived:'Archive'})[state],async()=>{
              await resultOf(client().from('offers').update({state}).eq('id',row.id).select('id').single());
              if(id===row.id){form.reset();id=null;preview.replaceChildren();}
              await load();
            }));
          }
          list.append(item);
        }
      } catch(e){list.textContent=e.message;}
    }
    document.querySelector('[data-target-tab="offers-tab"]').addEventListener('click',load);
  }
  window.academySchedule=async role=>{
    const anchor=get(role+'AssignedCoach');
    if(!anchor) return;
    let box=get(role+'ScheduleList');
    if(!box){box=el('details');box.id=role+'ScheduleList';anchor.after(box);}
    box.replaceChildren(el('summary','Upcoming academy training'));
    try {
      const rows=await resultOf(client().from('session_plans').select('*').gte('date',today()).order('date').limit(20));
      if(!rows.length) box.append(el('p','No upcoming sessions.'));
      for(const r of rows) box.append(el('p',[r.date,r.title,r.topic].filter(Boolean).join(' / ')));
    }catch(e){box.append(el('p','Schedule unavailable. '+e.message));}
  };
  document.addEventListener('academy-admin-ready',()=>{
    offers();
    const training=get('trainingManager'),accounts=get('accountManager');
    const members=el('select');members.required=true;
    const label=el('label','Player');label.append(members);training.append(label);
    const tab=key=>document.querySelector('[data-target-tab="'+key+'-tab"]');
    async function orders(){
      const root=get('orderManager');
      root.textContent='Loading...';
      try{
        const rows=await resultOf(client().from('shop_orders').select('*').order('created_at',{ascending:false}));
        root.textContent=rows.length?'':'No customer orders.';
        for(const order of rows){
          const item=el('article');
          item.append(el('h3',order.customer_name+' / '+rupees(order.total_amount)),
            el('p','RSA-'+order.id+' / '+order.status),
            el('p',[order.customer_phone,order.customer_email,order.product_name].join(' / ')));
          for(const product of Array.isArray(order.items)?order.items:[]) item.append(el('p',product.product_name+' x '+product.quantity));
          const transitions={pending_payment:['paid','cancelled'],paid:['processing'],processing:['shipped']};
          for(const state of transitions[order.status]||[])item.append(button('Mark '+state,async()=>{
            if(!confirm(state==='paid'?'Confirm you verified receipt of the full amount outside the website.':'Confirm status change to '+state+'?'))return;
            await resultOf(client().from('shop_orders').update({status:state}).eq('id',order.id).eq('status',order.status).select('id').single());
            await orders();
          }));
          root.append(item);
        }
      }catch(e){root.textContent=e.message;}
    }
    tab('shop').addEventListener('click',orders);
    const profile=()=>resultOf(client().rpc('current_user_profile_id'));
    tab('training').addEventListener('click',async()=>{
      members.replaceChildren();
      try {
        const players=await resultOf(client().from('profiles').select('id,name,email').eq('role','player').not('user_id','is',null).order('name'));
        players.forEach(p=>members.add(new Option(p.name+' / '+p.email,p.id)));
      }catch(e){alert(e.message);}
    });
    const student=()=>{if(!members.value) throw Error('Choose a player.');return members.value;};
    editor(training,[['date','Session date','date'],['title','Academy session'],['topic','Time, location and focus']],'Publish schedule',
      async row=>{await resultOf(client().from('session_plans').insert({...row,coach_id:await profile()}));});
    editor(training,[['date','Attendance date','date'],['status','Attendance',['Present','Absent','Excused']],['remarks','Notes','text',true]],'Record attendance',
      async row=>{await resultOf(client().from('attendance').upsert({...row,player_id:student(),marked_by:await profile()},{onConflict:'player_id,date'}));});
    editor(training,[['title','Portal announcement'],['content','Message','textarea'],['target_role','Audience',['all','parent','player']]],'Publish to portal',
      async row=>{await resultOf(client().from('announcements').insert({...row,author_id:await profile()}));});
    const marks=['batting','bowling','fielding','fitness'];
    const assessment=editor(training,[['report_date','Assessment date','date'],...marks.map(k=>[k,k+' (0-10)','number']),['feedback','Feedback','textarea']],'Save assessment',
      async row=>{await resultOf(client().from('performance_reports').insert({...row,player_id:student(),coach_id:await profile()}));});
    for(const k of marks) Object.assign(assessment.elements[k],{min:0,max:10,step:1});
    editor(get('invoiceManager'),[['total','Amount (INR)','number'],['billed','Billing date','date'],['due','Due date','date'],['details','Description']],'Issue invoice',async row=>{
      const select=get('auditPlayer');
      if(!select.value) throw Error('Select a player first.');
      await resultOf(client().rpc('issue_invoice',{...row,student:select.value}));
      select.dispatchEvent(new Event('change'));
    });
    const directory=el('section');
    const picker=el('select'),current=el('label','Manage a member');
    current.append(picker);
    const detail=el('div'),status=el('p');
    status.role='status';
    directory.append(el('h3','Member directory'),current,detail,status);
    accounts.append(directory);
    let people=[];
    const change=async (member,operation,fields={})=>{
      await resultOf(client().rpc('manage_member',{member_id:member.id,operation,...fields}));
      tab('relationships').click();
    };
    function memberForm(){
      const person=people.find(p=>p.id===picker.value);
      detail.replaceChildren();
      if(!person)return;
      if(person.account_status==='unlinked'){detail.append(el('p','No linked login. Contact support.'));return;}
      if(person.user_id){
        const fields=[['display_name','Profile name'],['phone_number','Phone','tel',true]];
        if(person.role==='player')fields.push(['batch','Training batch','text',true]);
        const form=editor(detail,fields,'Save profile',async values=>{
          await change(person,'edit',values);
          status.textContent='Profile updated.';
        });
        form.elements.display_name.value=person.name;
        form.elements.phone_number.value=person.phone||'';
        if(form.elements.batch)form.elements.batch.value=person.batch_name||'';
      }
      const removing=!!person.user_id;
      detail.append(button(removing?'Remove from academy':'Restore academy access',async()=>{
        const message=removing?'Remove academy access for '+person.email+'? Their sign-in identity and history will be kept for restoration.':'Restore access and previous links for '+person.email+'?';
        if(!confirm(message))return;
        await change(person,removing?'remove':'restore');
        status.textContent=removing?'Academy access removed. History retained.':'Academy access restored.';
      }));
    }
    picker.onchange=memberForm;
    tab('relationships').addEventListener('click',async()=>{
      const selected=picker.value;
      picker.replaceChildren();detail.replaceChildren();
      try{
        const rows=await resultOf(client().rpc('member_directory'));
        people=rows.filter(r=>['player','parent','coach'].includes(r.role));
        for(const p of people)picker.add(new Option([p.name,p.email,p.role==='player'?'student':p.role,p.account_status].filter(Boolean).join(' / '),p.id));
        if(people.some(p=>p.id===selected))picker.value=selected;
        memberForm();
      }catch(e){status.textContent=e.message;}
    });
    accounts.append(el('h3','Create an account'));
    editor(accounts,[['name','Full name'],['email','Account email','email'],['role','Role',['player','parent','coach']]],'Create account',async row=>{
      await resultOf(client().functions.invoke('academy-account',{body:row}));
      tab('relationships').click();
      return 'Account created. Finish linking players before sending a password setup email.';
    });
    editor(accounts,[['email','Linked account email','email']],'Send password setup email',async ({email})=>{
      const account=await resultOf(client().from('profiles').select('id,role').eq('email',email.trim().toLowerCase()).single());
      if(!['player','parent','coach'].includes(account.role)) throw Error('Choose a member account.');
      if(account.role==='parent'){
        const links=await resultOf(client().from('parent_student_relations').select('id').eq('parent_id',account.id).eq('active',true).limit(1));
        if(!links.length) throw Error('Link a child before sending the setup email.');
      }
      await resultOf(client().auth.resetPasswordForEmail(email,{redirectTo:new URL('portal.html',location.href).href}));
      return 'Password setup requested. Confirm receipt with the member.';
    });
  });
})();