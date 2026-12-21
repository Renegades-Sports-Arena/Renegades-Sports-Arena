// Portal and CMS controls. Authorization and balance checks are enforced by PostgreSQL.
function portalText(value) {
  const span = document.createElement('span');
  span.textContent = value ?? '';
  return span.innerHTML.replaceAll('"','&quot;').replaceAll("'",'&#39;');
}
const academyDate = () => new Intl.DateTimeFormat('sv-SE',{ timeZone:'Asia/Kolkata' }).format(new Date());
const rupees = n => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(n);
async function resultOf(query) {
  const {data,error} = await query;
  if (error) throw error;
  return data;
}
async function invoiceList(student) {
  const rows = await resultOf(window.supabaseClient.from('payment_history').select('*')
    .eq('player_id',student).order('due_date'));
  const events = rows.length && rows[0].fee_revision != null
    ? await resultOf(window.supabaseClient.from('fee_events').select('*')
      .in('invoice',rows.map(row=>row.id)).order('recorded_at')) : [];
  return rows.map(row=>{
    const history = events.filter(e=>e.invoice===row.id);
    const recorded = history.reduce((sum,e)=>sum+Math.round(Number(e.amount)*100),0);
    const amount = Math.round(Number(row.amount)*100);
    const paid = row.status==='paid' ? amount : recorded;
    const balance = (amount-paid)/100;
    const late = balance>0 && row.due_date<academyDate();
    const label = row.status==='paid' ? 'Paid' : late ? 'Overdue' : paid ? 'Partially Paid' : 'Due';
    return {...row,history,balance,label,paid:paid/100,late};
  });
}
function feeDetails(row) {
  const lines = row.history.map(e=>{
    if(e.kind==='deadline') return 'Due date changed from '+e.previous_due+' to '+e.event_date;
    return e.event_date+' · Coach recorded '+rupees(e.amount);
  });
  if(document.getElementById('feeAudit')) row.history.forEach((event,i)=>{
    lines[i]+=' | '+event.actor+' | '+new Date(event.recorded_at).toLocaleString();
  });
  if(row.payment_id) lines.push('Linked payment record');
  else if(row.status==='paid' && !row.history.some(e=>e.kind==='payment')) lines.push('Previously recorded as paid');
  const days=row.late?Math.floor((Date.parse(academyDate())-Date.parse(row.due_date))/86400000):0;
  return `<strong>${row.label}${days?' ('+days+' days)':''}</strong> · ${rupees(row.balance)} outstanding
    <p>${rupees(row.paid)} paid · ${row.late?'Overdue since':'Due'} ${portalText(row.due_date)}</p>
    <details><summary>History (${lines.length})</summary>${lines.map(l=>'<p>'+portalText(l)+'</p>').join('')||'No payments recorded.'}</details>`;
}
function renderInvoices(role,rows) {
  const body = document.getElementById(role+'PaymentsLog');
  body.replaceChildren();
  if (!rows.length) body.innerHTML='<tr><td colspan="6">No invoices issued</td></tr>';
  for (const row of rows) {
    const tr = body.insertRow();
    for(const value of [row.invoice_number,role==='player'?row.description:row.billing_date,rupees(row.amount)]) tr.insertCell().textContent=value;
    if(role==='player') tr.insertCell().textContent=row.due_date;
    tr.insertCell().innerHTML=feeDetails(row);
    const action = tr.insertCell();
    action.textContent=row.balance>0?'Contact the academy for payments':'No action needed';
  }
}
async function submitFee(row,action,values) {
  return resultOf(window.supabaseClient.rpc('portal_fee',{
    invoice_id:row.id,request_id:crypto.randomUUID(),revision:row.fee_revision,action,...values
  }));
}
async function showCoachFees() {
  const select=document.getElementById('feePlayer');
  const student=select.value;
  const box=document.getElementById('coachInvoices');
  box.textContent=student?'Loading invoices…':'No assigned players';
  if(!student) return;
  try {
    const rows=await invoiceList(student);
    if(select.value!==student) return;
    box.textContent=rows.length?'':'No invoices available for this player.';
    for(const row of rows){
      const article=document.createElement('article');
      article.className='fee-entry';
      article.innerHTML=`<h3>${portalText(row.invoice_number)} · ${rupees(row.amount)}</h3>${feeDetails(row)}`;
      box.append(article);
      if(row.balance<=0 || row.fee_revision==null) continue;
      for(const action of ['payment','deadline']){
        const form=document.createElement('form');
        const payment=action==='payment';
        form.innerHTML=`${payment?'<label>Amount (INR)<input name="amount" required type="number" step="0.01" min="0.01" max="'+row.balance+'"></label>':''}
          <label>${payment?'Payment date':'Due date'}<input type="date" name="day" required min="${row.billing_date}" value="${payment?academyDate():row.due_date}" ${payment?'max="'+academyDate()+'"':''}></label>
          <button class="btn btn-primary">${payment?'Record payment':'Set due date'}</button>`;
        form.onsubmit=async event=>{
          event.preventDefault();
          if(select.value!==student) return;
          const button=form.querySelector('button');
          button.disabled=true;
          try {
            await submitFee(row,action,{day:form.elements.day.value,value:form.elements.amount?.value||null});
            showToast(payment?'Payment recorded':'Due date saved','success');
            await showCoachFees();
          } catch(error){showToast(error.message,'error'); button.disabled=false;}
        };
        article.append(form);
      }
    }
  } catch(error){if(select.value===student) box.textContent='Unable to load fees. '+error.message;}
}
async function displayCoaches(role,id) {
  const output=document.getElementById(role+'AssignedCoach');
  output.textContent='Loading coach details…';
  const {data,error}=await window.supabaseClient.rpc('portal_coaches',{student:id});
  if(role==='parent' && document.getElementById('parentStudentSelector').value!==id) return;
  output.textContent=error?'Coach details unavailable':data.length?'Coach · '+data.map(c=>c.name).join(', '):'No assigned coach';
}
document.addEventListener('DOMContentLoaded',()=>{
  const form=document.getElementById('academyLinks');
  if(!form) return;
  const {member,student}=form.elements;
  const note=form.querySelector('output');
  const showLinks=async()=>{
    if(!member.value) return;
    const kind=member.selectedOptions[0].dataset.role;
    const key=member.value;
    const links=await resultOf(window.supabaseClient.from(kind+'_student_relations').select('*').eq(kind+'_id',key));
    if(member.value!==key) return;
    const linked=new Set(links.filter(l=>l.active!==false).map(l=>l.player_id));
    note.textContent='Linked players · '+([...student.options].filter(o=>linked.has(o.value)).map(o=>o.text).join(', ')||'None');
  };
  document.querySelector('[data-target-tab="relationships-tab"]').onclick=async()=>{
    note.textContent='Loading accounts…';
    member.replaceChildren();student.replaceChildren();
    try{
      const [sample]=await resultOf(window.supabaseClient.from('profiles').select('*').limit(1));
      if(sample?.portal_revision!==1){note.textContent='Assignment management is awaiting academy setup.';return;}
      const people=await resultOf(window.supabaseClient.from('profiles').select('id,name,email,role').order('name'));
      for(const p of people.filter(p=>['parent','coach','player'].includes(p.role))){
        const opt=new Option(p.name+' · '+p.role+' · '+p.email,p.id);
        opt.dataset.role=p.role;
        (p.role==='player'?student:member).add(opt);
      }
      if(!member.value || !student.value) note.textContent='No eligible accounts available.';
      else await showLinks();
    }catch(e){note.textContent=e.message;}
  };
  member.onchange=()=>showLinks().catch(e=>note.textContent=e.message);
  form.onsubmit=async e=>{
    e.preventDefault();
    const enabled=e.submitter.value==='link';
    if(!member.value || !student.value) return;
    const args={student:student.value,member:member.value,enabled};
    form.querySelector('fieldset').disabled=true;
    note.textContent='Saving…';
    try{
      await resultOf(window.supabaseClient.rpc('portal_assign',args));
      await showLinks();
      note.textContent='Saved. '+note.textContent;
    }catch(err){note.textContent=err.message;}
    finally{form.querySelector('fieldset').disabled=false;}
  };
});

document.addEventListener('academy-admin-ready',()=>{
  const nav=document.getElementById('sidebarMenu');
  const groups={
    'Operations':['bookings','audit','relationships','notifications'],
    'Programmes and events':['programs','mlb-programs','tournament-cms','fixtures-scoring','registrations-cms','queens-cms'],
    'Shop':['shop','coupons'],
    'Website':['general','hero','why','future-arena','clubs','coaches','facilities','gallery','reviews','hall-of-fame'],
    'Media and settings':['media-manager','audio-cms','export']
  };
  for(const [label,keys] of Object.entries(groups)){
    const title=document.createElement('strong');
    title.textContent=label;
    nav.append(title);
    for(const key of keys){
      const button=nav.querySelector('[data-target-tab="'+key+'-tab"]');
      if(button) nav.append(button);
    }
  }
  const audit=document.getElementById('feeAudit');
  const select=document.getElementById('auditPlayer');
  let request=0;
  async function load(){
    const current=++request;
    audit.textContent='Loading invoices...';
    try{
      const rows=await invoiceList(select.value);
      if(request!==current) return;
      audit.textContent=rows.length?'Recorded payments for this player: '+rupees(rows.reduce((n,r)=>n+r.paid,0)):'No invoices issued.';
      for(const row of rows){
        const entry=document.createElement('article');
        entry.className='fee-entry';
        entry.innerHTML='<h3>'+portalText(row.invoice_number)+' / '+rupees(row.amount)+'</h3>'+feeDetails(row);
        audit.append(entry);
      }
    }catch(error){if(current===request) audit.textContent=error.message;}
  }
  select.onchange=load;
  nav.querySelector('[data-target-tab="audit-tab"]').addEventListener('click',async()=>{
    ++request;
    select.replaceChildren();
    audit.textContent='Loading players...';
    try{
      const players=await resultOf(window.supabaseClient.from('profiles').select('id,name,email').eq('role','player').order('name'));
      for(const p of players) select.add(new Option(p.name+' / '+p.email,p.id));
      if(players.length) await load();
      else audit.textContent='No players found.';
    }catch(error){audit.textContent=error.message;}
  });
});
