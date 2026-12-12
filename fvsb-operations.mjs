import {readFvsbSchedule} from './fpso-schedule.mjs';
import {actionsRequired,flightPlan,flightWarnings,hotelPolicy,defaultPolicy,readiness,statuses,movementTypes,personnelTypes,serviceTypes,phases,flowForRotation,customChecklist} from './lib/fvsb-model.mjs';
import {workflowContacts} from './lib/fvsb-workflows.mjs';

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const dayMs=86400000;
const iso=time=>new Date(time).toISOString().slice(0,10);
const plus=(date,n)=>iso(Date.parse(date)+n*dayMs);
const shortDate=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
const weekdayName=new Intl.DateTimeFormat('en-GB',{weekday:'short',timeZone:'UTC'});
const showDate=value=>value?shortDate.format(new Date(value)):'—';
const money=(value,currency)=>new Intl.NumberFormat('en-GB',{style:'currency',currency}).format(value/100);
const currencyInput=value=>Number(value || 0).toFixed(2);
function minorUnits(value) {
  const amount=String(value || '0');
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) throw Error('Enter an amount with up to two decimal places');
  const [whole,fraction='']=amount.split('.');
  return Number(whole)*100+Number(fraction.padEnd(2,'0'));
}
const opts=(values,selected)=>Object.entries(Array.isArray(values)?Object.fromEntries(values.map(value=>[value,value])):values)
  .map(([value,label])=>`<option value="${esc(value)}"${value===selected?' selected':''}>${esc(label)}</option>`).join('');
const select=(name,label,values,current)=>`<label>${label}<select name="${name}">${opts(values,current)}</select></label>`;
const field=(name,label,value='',type='text',attributes='')=>
  `<label>${label}<input autocomplete="off" name="${name}" type="${type}" value="${esc(value)}" ${attributes}></label>`;
const note=(name,label,value='')=>`<label>${label}<textarea name="${name}" rows="3">${esc(value)}</textarea></label>`;
const check=(name,label,value=false)=>`<label class="fv-check"><input type="checkbox" name="${name}"${value?' checked':''}>${label}</label>`;
const button=(label,action,id='',primary=false)=>`<button type="button" class="${primary?'primary':'secondary'}" data-fv="${action}" data-id="${esc(id)}">${esc(label)}</button>`;
const chip=(label,key='')=>`<span class="fv-chip ${key}">${esc(label)}</span>`;
const grid=(headers,rows,empty='No records')=>rows.length?`<div class="fv-scroll"><table><thead><tr>${headers.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>
  <tbody>${rows.map(row=>`<tr>${row.map(cell=>`<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:`<p class="fv-empty">${empty}</p>`;
const booted=new WeakMap();
const tabs={dashboard:'Dashboard',planner:'Monthly crew planner',rotation:'Rotation & Flow',people:'Crew database',
  services:'Service bookings',documents:'Training, medical & permits',contacts:'Contacts',recurring:'Recurring services',
  finance:'Reconciliation',activity:'Activity',policy:'Internal rules',access:'Access'};
const titles={import:'Review Excel schedule',person:'Personnel profile',rotation:'Rotation',movement:'Crew movement',
  task:'Checklist task',booking:'Service booking',contact:'Contact',document:'Private document or expiry record',
  recurring:'Recurring service',financial:'Reconciliation line',policy:'FVSB internal rules',grant:'Named FVSB access',
  flow:'แก้ไข Flow',checklist:'แก้ไข Checklist',intake:'รับ Crew List',emergency:'Emergency Job','recurring-charge':'Record renewal invoice'};
const emptyOption=(items,label='— Select —')=>({'':label,...items});
const attachment=(id,label='Open file')=>`<a href="/api/operations?action=fvsb.download&amp;id=${encodeURIComponent(id)}">${esc(label)}</a>`;

function addStyles() {
  if (document.getElementById('fvsb-operations-css')) return;
  const link=document.createElement('link');
  link.id='fvsb-operations-css';link.rel='stylesheet';link.href=new URL('./fvsb-operations.css',import.meta.url);
  document.head.append(link);
}
async function api(action,params={},post) {
  const response=await fetch('/api/operations?'+new URLSearchParams({action,...params}),{
    credentials:'same-origin',cache:'no-store',...(post ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(post)} : {})
  });
  const value=await response.json().catch(()=>({}));
  if (!response.ok) throw Object.assign(Error(value.error || 'Could not open FVSB Operations'),{status:response.status});
  return value;
}
async function fileBody(file) {
  if (!file?.size) return null;
  if (file.size>2*1024*1024) throw Error('Choose a PDF, PNG or JPEG up to 2 MB');
  const bytes=new Uint8Array(await file.arrayBuffer());
  let binary='';
  for (let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return {name:file.name,data:btoa(binary)};
}

export function openFvsbOperations(section,targetDate='') {
  if (booted.has(section)) return booted.get(section)(targetDate);
  addStyles();
  section.innerHTML=`<div class="fvsb-app"><header class="panel fv-header"><div><h2>FVSB Operations</h2><p>Bualuang · Crew Change</p></div>
    <div class="fv-actions" data-fv-actions></div></header><nav class="fv-nav" aria-label="FVSB Operations" data-fv-nav></nav>
    <div class="fv-notice" data-fv-message role="status"></div><div data-fv-body></div><dialog aria-labelledby="fv-dialog-title" data-fv-dialog></dialog></div>`;
  const root=section.firstElementChild;
  const find=selector=>root.querySelector(selector);
  const dialog=find('[data-fv-dialog]');
  const body=find('[data-fv-body]');
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  let record=null, loading=false, saving=false, requestId=0;
  let view='dashboard', month=today.slice(0,7), chosenDay=today, week=plus(today,-((new Date(today).getUTCDay()+6)%7));
  let rotationId='', query='', statusFilter='', events=[], grants=[], historyFor='', form=null;
  const state=()=>record.state;
  const editable=()=>['owner','coordinator'].includes(record?.grant.role);
  const canFinance=()=>record?.grant.finance===true;
  const owner=()=>record?.grant.role==='owner';
  const person=id=>state().people.find(p=>p.id===id);
  const rotation=()=>state().rotations.find(r=>r.id===rotationId);
  const rotationDay=date=>state().rotations.find(r=>r.date===date);
  const movement=id=>state().movements.find(m=>m.id===id);
  const applies=(name,extra=statusFilter)=>String(name??'').toLowerCase().includes(query.toLowerCase()) &&
    (!extra || String(name??'').toLowerCase().includes(extra.toLowerCase()));
  const say=(message,error=false)=>{
    const notice=find('[data-fv-message]');
    notice.textContent=message;
    notice.classList.toggle('fv-error',error);
  };
  function heading(title,actions='') {return `<div class="panel-head fv-section"><h2>${esc(title)}</h2><div class="fv-actions">${actions}</div></div>`;}
  const showError=error=>{
    if ([401,403].includes(error.status)) {
      record=null;
      find('[data-fv-actions]').innerHTML='';
      find('[data-fv-nav]').innerHTML='';
    }
    body.innerHTML=`<section class="panel"><h2>FVSB Operations</h2><p>${esc(error.message)}</p>
      <div class="fv-actions">${error.status===401?'<a class="secondary" href="/api/auth?mode=start">Sign in with GitHub</a>':''}
      ${button('Reload','reload')}</div></section>`;
  };
  async function load(on='') {
    if (on) {
      chosenDay=on;
      month=on.slice(0,7);
      rotationId='';
      view='rotation';
      query='';
      statusFilter='';
    }
    if (loading) return;
    loading=true;
    try {
      record=await api('fvsb.state');
      if (!rotationId) rotationId=rotationDay(chosenDay)?.id || '';
      render();
      if (view==='activity' || view==='access') await loadAux();
    } catch(error) { showError(error); }
    finally { loading=false; }
  }
  async function loadAux() {
    const token=++requestId;
    const current=view;
    try {
      if (current==='activity') {
        const value=await api('fvsb.events',historyFor?{entityId:historyFor}:{});
        if (token===requestId && view===current) {events=value.events;renderBody();}
      }
      if (current==='access' && owner()) {
        const value=await api('fvsb.grants');
        if (token===requestId && view===current) {grants=value.grants;renderBody();}
      }
    } catch(error) {if (token===requestId) say(error.message,true);}
  }
  function go(next) {
    if (view!==next) {query='';statusFilter='';}
    view=next;
    requestId++;
    render();
    if (view==='activity' || view==='access') void loadAux();
  }
  function openDay(date) {
    chosenDay=date;
    month=date.slice(0,7);
    rotationId=rotationDay(date)?.id || '';
    go('rotation');
  }
  const chooseMonth=()=>field('fv-month','Month',month,'month');
  const filter=(label='Search',values=[])=>`<div class="fv-filter">${field('fv-search',label,query,'search')}
    ${values.length?select('fv-filter','Filter',emptyOption(Object.fromEntries(values.map(v=>[v,v])),'All'),statusFilter):''}</div>`;
  function render() {
    find('[data-fv-actions]').innerHTML=button('Refresh','reload')+
      (editable()?'<label class="fv-file">Import Excel<input type="file" accept=".xlsx" data-fv-upload></label>':'');
    find('[data-fv-nav]').innerHTML=Object.entries(tabs)
      .filter(([key])=>key!=='access'||owner()).filter(([key])=>key!=='finance'||canFinance())
      .map(([key,label])=>`<button type="button" data-fv="view" data-id="${key}" aria-current="${key===view?'page':'false'}">${label}</button>`).join('');
    renderBody();
  }
  function renderBody() {
    if (!record) return;
    const wide=body.querySelector('.fv-month-scroll');
    const left=wide?.scrollLeft || 0;
    const pages={dashboard,planner,rotation:roundPage,people:peoplePage,services:servicesPage,documents:documentsPage,
      contacts:contactsPage,recurring:recurringPage,finance:financePage,activity:activityPage,policy:policyPage,access:accessPage};
    body.innerHTML=pages[view]();
    const scroller=body.querySelector('.fv-month-scroll');
    if (scroller) scroller.scrollLeft=left;
  }
  function dashboard() {
    const due=actionsRequired(state(),today);
    const days=Array.from({length:7},(_,index)=>plus(week,index));
    return `<section class="panel">${heading('Weekly rotations',button('‹','week','-1')+button('›','week','1')+(editable()?button('Create rotation','new-rotation',chosenDay,true):'')+
      (editable()&&record.grant.medical?button('Emergency Job','new-emergency'):''))}
      <div class="fv-week">${days.map(on=>{
        const r=rotationDay(on), weekday=new Date(on).getUTCDay();
        const bundle=r?readiness(state(),r.id):null;
        const review=state().policy.receiveDays.includes(weekday);
        const expected=state().policy.rotationDays.includes(weekday);
        return `<button type="button" class="fv-day" data-fv="round-day" data-id="${on}">
          <strong>${weekdayName.format(new Date(on))} ${showDate(on)}</strong><small>${r?esc(r.phase):expected?'Usual heli day':'—'}</small>
          ${review?`<small class="fv-review">List ${esc(state().policy.receiveTime)}</small>`:''}
          ${bundle?chip(bundle.ready?'Ready':bundle.done+'/'+bundle.total+' ready',bundle.ready?'ready':''):''}
        </button>`;
      }).join('')}</div></section>
      <section class="panel">${heading('Action required')}<div class="fv-split">
        <div><h3>Blocked or due tasks</h3>${grid(['Task','Due'],due.tasks.slice(0,20).map(t=>[button(t.title,'edit-task',t.id),showDate(t.followUp||t.due)]),'No tasks due')}</div>
        <div><h3>Document expiry alerts</h3>${grid(['Crew / document','Expiry','Alert'],due.expiries.slice(0,20).map(d=>[esc((person(d.personId)?.name||'')+' · '+d.kind),showDate(d.expiry),chip(d.alert,'wait')]),'No alerts in your access scope')}</div>
      </div></section>${flightAlerts(due.flights.slice(0,20))}`;
  }
  function flightAlerts(warnings) {
    if (!warnings.length) return '';
    return `<section class="panel">${heading('Flight confirmation alerts')}
      ${grid(['Rotation','Personnel','Confirm by','Alert'],warnings.map(w=>[
        button(w.date,'round-day',w.date),esc(person(w.personId)?.name),showDate(w.confirmBy),
        esc(w.lateList?'ได้รับรายชื่อหลังวันเป้าหมาย '+showDate(w.received):'ยังไม่ได้ยืนยันหลังวันเป้าหมาย')
      ]))}</section>`;
  }
  function planner() {
    const workbook=state().schedule;
    if (!workbook) return `<section class="panel">${heading('Monthly crew planner')}<p>Import the <b>MEDCO &amp; FVSB</b> sheet to create rotations and link movements.</p></section>`;
    const archived=workbook.archivedMonths?.[month];
    const schedule=archived || workbook;
    const start=new Date(month+'-01T00:00:00Z');
    const last=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate();
    const range=Array.from({length:last},(_,index)=>plus(month+'-01',index));
    const slots=[];
    schedule.people.filter(p=>applies(p.name+' '+p.company+' '+p.position,'')).forEach((row,index)=>{
      const no=row.slot ?? index+1;
      const previous=slots.at(-1);
      if (!previous || previous.no!==no || previous.company!==row.company || previous.position!==row.position)
        slots.push({no,company:row.company,position:row.position,people:[]});
      slots.at(-1).people.push(row);
    });
    const hues=new Map();
    const rows=slots.map(slot=>{
      const key=slot.position.toUpperCase();
      if (!hues.has(key)) hues.set(key,(192+hues.size*137.508)%360);
      return `<tbody class="fv-slot" style="--role-hue:${hues.get(key).toFixed(1)}">
        ${slot.people.map((row,index)=>`<tr>${index===0?`<td class="fv-number" rowspan="${slot.people.length}">${esc(slot.no)}</td>`:''}
          <th scope="row" class="fv-name">${esc(row.name)}</th>
          ${index===0?`<td class="fv-company" rowspan="${slot.people.length}">${esc(slot.company)}</td><td class="fv-position" rowspan="${slot.people.length}">${esc(slot.position)}</td>`:''}
          ${range.map(on=>{
            const code=row.entries[on];
            return `<td>${code==='HO'||code==='HI'?`<button type="button" class="fv-code ${code.toLowerCase()}" data-fv="round-day" data-id="${on}" aria-label="${esc(row.name+' '+code+' '+showDate(on))}">${code}</button>`:esc(code??'–')}</td>`;
          }).join('')}</tr>`).join('')}</tbody>`;
    }).join('');
    return `<section class="panel">${heading('Monthly crew planner',chooseMonth())}
      <p class="fv-sub">Revision ${esc(schedule.revision)} · ${esc(schedule.source)}${archived?' · Previous workbook':''}</p>${filter('Find name or position')}
      ${!archived && !workbook.months.includes(month)?'<p class="fv-empty">This month is outside the imported workbook.</p>':
        `<div class="fv-scroll fv-month-scroll" tabindex="0" role="region" aria-label="Scrollable month">
          <table style="--days:${last}" aria-label="Monthly crew planner from Excel">
          <thead><tr><th class="fv-number">No.</th><th class="fv-name">Name</th><th class="fv-company">Company</th><th class="fv-position">Position</th>
            ${range.map(on=>{
              const day=new Date(on).getUTCDay(),r=rotationDay(on);
              const hasCode=schedule.people.some(row=>['HO','HI'].includes(row.entries[on]));
              const active=r?state().movements.filter(m=>m.rotationId===r.id && m.active):[];
              const inbound=active.filter(m=>m.direction==='Inbound').length;
              const label=weekdayName.format(new Date(on))+' '+showDate(on)+(r?` · ${inbound} Inbound / ${active.length-inbound} Outbound`:'');
              return `<th class="${state().policy.receiveDays.includes(day)?'fv-review ':''}${hasCode||active.length?'fv-travel':''}">
                <button type="button" data-fv="round-day" data-id="${on}" aria-label="${esc(label)}" title="${esc(label)}">${Number(on.slice(-2))}</button></th>`;
            }).join('')}</tr></thead>${rows}</table></div>`}
      <p class="fv-sub">Select an HO / HI cell or date to open its Rotation &amp; Flow.</p></section>`;
  }
  function roundDiagram(r,ready) {
    const canEdit=editable() && r.phase!=='Closed';
    const checklist=customChecklist(state(),r.id);
    return `<section class="panel">${heading('Flow รอบขึ้น–ลงเรือ',canEdit?button('แก้ไข Flow','edit-flow',r.id):'')}
      <div class="fv-diagram">
        <ol class="fv-diagram-steps">
          ${flowForRotation(r).map((step,index)=>`<li${index===5?' class="fv-diagram-gate"':''}>
            <article><span>${index+1}</span><div><h3>${esc(step.title)}</h3><p>${esc(step.note)}</p>
            ${index===5?`<div class="fv-actions">${chip(ready.ready?'ครบ → Ready':ready.pending.length+' รายการบังคับยังค้าง',ready.ready?'ready':'wait')}
              <strong class="fv-sub">ถ้ายังไม่ครบ ↶ กลับไปติดตาม Checklist</strong></div>`:''}</div></article></li>`).join('')}
        </ol>
        <div>
          ${heading('Checklist เพิ่มเติม',canEdit?button('แก้ไข Checklist','edit-checklist',r.id):'')}
          <p class="fv-sub">รายการเสริมของรอบนี้ งานบังคับและหลักฐานอยู่ใน Checklist ด้านล่าง</p>
          <div class="fv-extra-checks">${checklist.map(task=>`<label class="fv-check">
            <input type="checkbox" data-fv-extra-check="${esc(task.id)}" ${task.status==='Completed'?'checked':''} ${canEdit?'':'disabled'}>
            <span>${esc(task.title)}</span></label>`).join('')||'<p class="fv-empty">ยังไม่มีรายการเพิ่มเติม</p>'}</div>
        </div>
      </div></section>`;
  }
  function taskRows(tasks) {
    return grid(['Task','Personnel','Due','PIC','Status'],tasks.map(t=>[
      button(t.title,'edit-task',t.id),esc(person(movement(t.movementId)?.personId)?.name || '—'),
      showDate(t.due),esc(t.pic || '—'),chip(t.status,['Completed','Confirmed'].includes(t.status)?'ready':'')
    ]));
  }
  function roundWorkflows(r) {
    const tasks=state().tasks.filter(task=>task.rotationId===r.id && !task.withdrawn && task.workflow);
    const profiles=tasks.filter(task=>task.profileChecklist);
    const groups=['Preparation','Flight','Hotel','Transportation','Training','Medical'].map(name=>{
      const items=tasks.filter(t=>t.workflow===name && !t.profileChecklist);
      const done=items.filter(t=>['Completed','Confirmed'].includes(t.status)).length;
      const total=name==='Preparation'?10:items.length;
      if (!items.length && name!=='Preparation') return '';
      return `<details class="fv-workflow" ${name==='Preparation'?'open':''}><summary>
        <strong>${name==='Preparation'?'Rotation Preparation':name}</strong> ${chip(done+'/'+total)}</summary>${taskRows(items)}</details>`;
    }).join('');
    const profileMovements=[...new Set(profiles.map(task=>task.movementId))];
    const profileRows=profileMovements.map(id=>{
      const checklist=profiles.filter(t=>t.movementId===id);
      return `<details class="fv-workflow" ${profileMovements.length===1?'open':''}><summary><strong>Inbound · Crew · Thai</strong>
        · ${esc(person(movement(id)?.personId)?.name)} ${chip(checklist.filter(t=>['Completed','Confirmed'].includes(t.status)).length+'/'+checklist.length)}</summary>
        ${['Preparation','Flight','Hotel','Transportation','Final Check'].map(name=>{
          const items=checklist.filter(t=>t.workflow===name);
          return items.length?`<h3>${name==='Transportation'?'Transport':name}</h3>${taskRows(items)}`:'';
        }).join('')}</details>`;
    }).join('');
    const managing=editable() && phases.indexOf(r.phase)<phases.indexOf('Executed');
    const intake=managing?button('บันทึกรับ Crew List','edit-intake',r.id)+(r.detailedWorkflow?'':button('สร้าง Checklist ตามโปรไฟล์','generate',r.id,true)):'';
    const coordinators=['inbound','outbound'].map(role=>{
      const contact=state().contacts.find(c=>c.workflowRole===role);
      return contact?`${esc(workflowContacts[role])} · ${esc(contact.name)}${contact.email?` · <a href="mailto:${encodeURIComponent(contact.email)}">${esc(contact.email)}</a>`:''}`:'';
    }).filter(Boolean);
    return `<section class="panel">${heading('Workflow ตามประเภทงาน',intake)}
      <p class="fv-sub">Inbound ${esc(r.intake?.inbound || '—')} · Outbound ${esc(r.intake?.outbound || '—')} · PIC ${esc(r.intake?.pic || '—')}</p>
      ${coordinators.map(line=>`<p class="fv-sub">${line}</p>`).join('')}
      ${!r.detailedWorkflow?'<p class="fv-sub">เปิดรายการตามบริการด้วย Generate checklist หรือเมื่อเริ่ม Planned</p>':''}
      ${groups}${profileRows}</section>${flightAlerts(flightWarnings(state(),r,today))}`;
  }
  function roundPage() {
    const r=rotation();
    const rounds=state().rotations.slice().sort((a,b)=>a.date.localeCompare(b.date));
    const selector=select('fv-rotation','Rotation',emptyOption(Object.fromEntries(rounds.map(r=>[r.id,r.date+' · '+r.phase]))),r?.id);
    if (!r) return `<section class="panel">${heading('Rotation & Flow',selector)}
      <p>No rotation selected · ${esc(chosenDay)}</p>${editable()?button('Create rotation','new-rotation',chosenDay,true):''}</section>`;
    const ready=readiness(state(),r.id);
    const all=state().movements.filter(m=>m.rotationId===r.id);
    const active=all.filter(m=>m.active);
    const next=phases[phases.indexOf(r.phase)+1];
    const closed=r.phase==='Closed';
    const planning=phases.indexOf(r.phase)<phases.indexOf('Executed');
    const persons=direction=>grid(['Name','Company','Position','Classification','Readiness',''],active.filter(m=>m.direction===direction).map(m=>{
      const p=person(m.personId);
      const tasks=state().tasks.filter(t=>t.movementId===m.id&&t.mandatory&&t.preparation&&!t.withdrawn);
      const pending=tasks.filter(t=>ready.pending.includes(t.id)).length;
      return [esc(p?.name),esc(p?.company),esc(p?.position),esc(p?.classification),chip(pending?pending+' pending':'Ready',pending?'wait':'ready'),
        editable()&&planning?button('Edit','edit-movement',m.id):''];
    }));
    const archived=all.filter(m=>!m.active);
    const actions=editable()&&!closed ? (planning?button('Add movement','new-movement',r.id)+button('Generate checklist','generate',r.id):'')+
      (next && (next!=='Closed'||canFinance())?button('Move to '+next,'advance',r.id,true):'') : '';
    const tasks=state().tasks.filter(t=>t.rotationId===r.id&&!t.withdrawn&&applies(t.title+' '+t.pic+' '+(person(movement(t.movementId)?.personId)?.name||''),'')
      &&(!statusFilter||t.status===statusFilter));
    const stages=phases.map((stage,index)=>`<li class="${index<=phases.indexOf(r.phase)?'reached':''}">${stage}</li>`).join('');
    return `<section class="panel">${heading('Rotation & Flow',selector)}<div class="fv-bar">
      <strong>${esc(r.date)} · ${esc(r.phase)}</strong>${chip(ready.ready?'Ready':ready.done+' of '+ready.total+' mandatory tasks complete',ready.ready?'ready':'wait')}
      ${button('View date in planner','view-plan',r.date)}</div><ol class="fv-phases">${stages}</ol><div class="fv-actions">${actions}</div></section>
      ${roundDiagram(r,ready)}
      ${roundWorkflows(r)}
      <section class="panel"><div class="fv-split"><div><h3>Inbound</h3>${persons('Inbound')}</div><div><h3>Outbound</h3>${persons('Outbound')}</div></div>
      ${archived.length?`<p class="fv-sub">${archived.length} withdrawn movement(s). Their bookings and history remain available.</p>`:''}</section>
      <section class="panel">${heading('Checklist',editable()&&!closed?button('Add task','new-task',r.id):'')}${filter('Find task or PIC',statuses)}
      <div class="fv-kanban" aria-label="Kanban task board">${statuses.filter(status=>!statusFilter||status===statusFilter).map(status=>{
        const entries=tasks.filter(t=>t.status===status);
        return `<section><h3>${status} <small>${entries.length}</small></h3>${entries.map(t=>`<article>
          ${button(t.title,'edit-task',t.id)}<p>${esc(t.pic || 'Unassigned')} · ${showDate(t.due)} · ${esc(t.priority)}</p>
          ${t.compliance?chip('Compliance','wait'):t.mandatory?chip('Mandatory'):''}</article>`).join('')}</section>`;
      }).join('')}</div></section>
      <section class="panel">${heading('Bookings for this rotation',editable()&&!closed?button('Add booking','new-booking',r.id):'')}
      ${bookingCards(state().bookings.filter(b=>b.rotationId===r.id))}</section>`;
  }
  function peoplePage() {
    const rows=state().people.filter(p=>applies(p.name+' '+p.company+' '+p.position,'') && (!statusFilter||p.classification===statusFilter));
    return `<section class="panel">${heading('Crew database',editable()?button('Add personnel','new-person','',true):'')}${filter('Find personnel',personnelTypes)}
    ${grid(['Name','Company','Position','Class','Nationality',''],rows.map(p=>[esc(p.name),esc(p.company),esc(p.position),
      esc(p.classification),esc(p.nationality),button(editable()?'Edit':'View','edit-person',p.id)]))}</section>`;
  }
  function servicesPage() {
    const bookings=state().bookings.filter(b=>applies(b.reference+' '+b.vendor+' '+(person(movement(b.movementId)?.personId)?.name||''),'')
      &&(!statusFilter||b.type===statusFilter));
    const activeTasks=state().tasks.filter(t=>!t.withdrawn&&t.service&&(!statusFilter||t.service===statusFilter));
    return `<section class="panel">${heading('Service bookings',editable()?button('Add booking','new-booking',rotationId,true):'')}${filter('Find reference, vendor or crew',serviceTypes)}
      ${bookingCards(bookings)}</section>
      <section class="panel">${heading('Service checklist')}${grid(['Task','Due','Status'],activeTasks.map(t=>[button(t.title,'edit-task',t.id),showDate(t.due),esc(t.status)]))}</section>`;
  }
  function bookingCards(bookings) {
    return `<div class="fv-cards">${bookings.map(b=>{
      const canEdit=editable() && state().rotations.find(r=>r.id===b.rotationId)?.phase!=='Closed';
      return `<article><div class="fv-bar"><strong>${esc(b.type)} ${esc(b.number)}</strong>${chip(b.status,b.status==='Confirmed'?'ready':'')}</div>
        <p>${esc(b.date)} ${esc(b.time)} · ${esc(b.vendor||'Vendor pending')}</p><p class="fv-sub">${esc(person(movement(b.movementId)?.personId)?.name||'Rotation booking')} · ${esc(b.reference||'No reference')}</p>
        ${b.details?.course?`<p>${esc(b.details.course)}</p><p class="fv-sub">Hotel ${esc(money(b.details.hotelCost || 0,b.currency))} · Flight ${esc(money(b.details.flightCost || 0,b.currency))}</p>`:''}
        ${b.details?.checkIn || b.details?.checkOut?`<p class="fv-sub">Stay ${esc(b.details.checkIn || '—')} → ${esc(b.details.checkOut || '—')} · ${esc(b.details.payer || 'Payer pending')}</p>`:''}
        ${chip(money(b.cost,b.currency))} ${button(canEdit?'Edit':'View','edit-booking',b.id)}${movement(b.movementId)?.active===false?chip('Withdrawn movement','wait'):''}</article>`;
    }).join('')||'<p class="fv-empty">No bookings</p>'}</div>`;
  }
  function documentsPage() {
    const documentRows=state().documents.filter(d=>applies(d.label+' '+(person(d.personId)?.name||''),'')&&(!statusFilter||d.kind===statusFilter));
    const requiredTasks=state().tasks.filter(t=>!t.withdrawn&&!t.emergencyId&&(['Medical','Training'].includes(t.workflow)||/medical|train|permit|visa/i.test(t.title)));
    return `<section class="panel">${heading('Training, medical & permits',editable()?button('Add record or attachment','new-document',rotationId,true):'')}
      ${filter('Find document or personnel',['Training','Medical','Visa','Work Permit','Urgent Work Permit','Personal','Attachment'])}
      ${grid(['Personnel','Type','Reference','Expiry','File'],documentRows.map(d=>[esc(person(d.personId)?.name||'—'),esc(d.kind),esc(d.label),showDate(d.expiry),d.file?attachment(d.id):'—']))}
      <p class="fv-sub">Medical and personal documents require their own FVSB access.</p></section>
      <section class="panel">${heading('Training, medical and permit tasks')}${grid(['Task','Due','Status','Priority'],
      requiredTasks.map(t=>[button(t.title,'edit-task',t.id),showDate(t.due),esc(t.status),esc(t.priority)]))}</section>
      ${record.grant.medical?emergencyJobs():''}`;
  }
  function emergencyJobs() {
    return `<section class="panel">${heading('Emergency Medical Assistance',editable()?button('Emergency Job','new-emergency','',true):'')}
      ${(state().emergencies || []).map(job=>`<details class="fv-workflow"><summary>
        <strong>${esc(job.location)}</strong> · ${esc(job.status)} · ${esc(person(job.personId)?.name || 'Personnel not specified')}</summary>
        <div class="fv-actions">${button(editable()?'Edit emergency job':'View emergency job','edit-emergency',job.id)}</div>
        ${taskRows(state().tasks.filter(task=>task.emergencyId===job.id))}</details>`).join('')||'<p class="fv-empty">No emergency jobs</p>'}</section>`;
  }
  function contactsPage() {
    return `<section class="panel">${heading('Contact directory',editable()?button('Add contact','new-contact','',true):'')}${filter('Find contact or organization')}
      ${grid(['Name','Organization','Role','Email','Phone',''],state().contacts.filter(c=>applies(c.name+' '+c.organization,''))
        .map(c=>[esc(c.name),esc(c.organization),esc(workflowContacts[c.workflowRole] || c.role),esc(c.email),esc(c.phone),button('Open','edit-contact',c.id)]))}</section>`;
  }
  function recurringPage() {
    return `<section class="panel">${heading('Recurring services',editable()?button('Schedule renewal','new-recurring','',true):'')}
      ${state().recurring.map(r=>{
        const task=state().tasks.find(t=>t.key==='recurring:'+r.id);
        if (task?.withdrawn) return '';
        const steps=[task,...state().tasks.filter(t=>t.recurringId===r.id && !t.withdrawn)].filter(Boolean);
        return `<details class="fv-workflow"><summary><strong>${esc(r.service)}</strong> · ${esc(r.due)}
          ${r.vesselId?` · ${esc(state().policy.vesselName || defaultPolicy.vesselName)}`:''}</summary>
          ${taskRows(steps)}${r.invoice?`<p class="fv-sub">Invoice ${esc(r.invoice.reference)} · ${esc(money(r.invoice.amount,r.invoice.currency))}</p>`:''}
          ${canFinance()&&editable()&&r.vesselId?button('Record invoice','new-recurring-charge',r.id):''}</details>`;
      }).join('')||'<p class="fv-empty">No services scheduled</p>'}</section>`;
  }
  function financePage() {
    if (!canFinance()) return '<section class="panel"><p>Financial access is required.</p></section>';
    return `<section class="panel">${heading('Financial reconciliation',editable()?button('Add line','new-financial',rotationId,true):'')}${filter('Find vendor or reference',['Pending','Reconciled'])}
      ${grid(['Rotation','Vendor','Reference','Amount','Status',''],state().financial.filter(f=>applies(f.vendor+' '+f.reference,'')&&(!statusFilter||f.status===statusFilter))
        .map(f=>[esc(state().rotations.find(r=>r.id===f.rotationId)?.date),esc(f.vendor),esc(f.reference),esc(money(f.amount,f.currency)),esc(f.status),button('Open','edit-financial',f.id)]))}</section>`;
  }
  function activityPage() {
    return `<section class="panel">${heading(historyFor?'Task audit history':'Activity timeline',historyFor?button('All activity','all-activity'):'')}${filter('Find actor or action')}
      <ol class="fv-activity">${events.filter(e=>applies(e.actor+' '+e.action,'')).map(e=>`<li><strong>${esc(e.action)}</strong> ${esc(e.actor)}
        ${e.details?.from?`<span>${esc(e.details.from)} → ${esc(e.details.to)}</span>`:''}
        <small>${esc(new Date(e.created_at).toLocaleString('en-GB',{timeZone:'Asia/Bangkok'}))}</small></li>`).join('')}</ol></section>`;
  }
  function policyPage() {
    return `<section class="panel">${heading('FVSB internal rules',owner()?button('Edit rules','edit-policy','',true):'')}
      <p>Operational defaults for FVSB.</p><pre class="fv-policy">${esc(JSON.stringify(state().policy,null,2))}</pre></section>`;
  }
  function accessPage() {
    return `<section class="panel">${heading('Named access',owner()?button('Set access','new-grant','',true):'')}
      ${grid(['GitHub login','Role','Personal','Medical','Finance'],grants.map(g=>
        [esc(g.login),esc(g.role),g.personal?'Yes':'—',g.medical?'Yes':'—',g.finance?'Yes':'—']))}</section>`;
  }
  const rosterChoices=()=>Object.fromEntries(state().people.map(p=>[p.id,p.name+' · '+p.classification]));
  const roundChoices=()=>Object.fromEntries(state().rotations.map(r=>[r.id,r.date+' · '+r.phase]));
  const contactChoices=()=>emptyOption(Object.fromEntries(state().contacts.map(c=>[c.id,c.name])),'No contact');
  const movementChoices=id=>emptyOption(Object.fromEntries(state().movements.filter(m=>m.rotationId===id&&m.active).map(m=>[m.id,(person(m.personId)?.name||'')+' · '+m.direction])),'Rotation level');
  const bookChoices=()=>emptyOption(Object.fromEntries(state().bookings.map(b=>[b.id,b.type+' '+(b.number||b.reference||b.date)])),'No linked booking');
  function bookingDetailsFields(type,item,move) {
    const info=item.details || {};
    if (type==='Hotel') return field('checkIn','Check-in',info.checkIn,'date')+field('checkOut','Check-out',info.checkOut,'date')+
      field('payer','Room charge payer',info.payer)+check('transfer','Airport transfer confirmed',info.transfer);
    if (type==='Training') return field('course','Course name',info.course)+
      field('hotelCost','Training hotel cost',currencyInput((info.hotelCost || 0)/100),'number','min="0" step="0.01"')+
      field('flightCost','Training flight cost',currencyInput((info.flightCost || 0)/100),'number','min="0" step="0.01"')+
      select('certificateId','Certificate',emptyOption(Object.fromEntries(state().documents.filter(d=>d.kind==='Training'&&move?.personId===d.personId)
        .map(d=>[d.id,d.label+(d.expiry?' · expires '+d.expiry:'')])),'No certificate'),info.certificateId);
    if (type==='Transportation') return field('pickup','Pickup point',info.pickup)+field('destination','Destination',info.destination);
    return '';
  }
  const checklistEntry=(task={})=>`<div class="fv-check-entry">
    <label>รายการ<input name="checklist-title" data-task-id="${esc(task.id)}" value="${esc(task.title)}" maxlength="120" required></label>
    ${button('ลบ','remove-check-entry')}</div>`;
  function formFields(kind,item={}) {
    switch(kind) {
      case 'flow': {
        const steps=flowForRotation(item);
        return select('step','เลือกขั้นตอน',Object.fromEntries(steps.map((step,index)=>[index,(index+1)+'. '+step.title])),'0')+
          field('title','ชื่อขั้นตอน',steps[0].title,'text','maxlength="95" required')+note('note','รายละเอียด',steps[0].note);
      }
      case 'checklist':return `<div class="fv-check-editor"><p class="fv-sub">เพิ่ม แก้ไข หรือลบรายการเสริมของรอบนี้</p>
        <div data-checklist-entries>${customChecklist(state(),item.id).map(checklistEntry).join('')}</div>
        ${button('เพิ่มรายการ','add-check-entry')}</div>`;
      case 'import':return `<p>${esc(item.source)} · ${item.people.length} people · ${item.months.length} months</p>
        <p>HO and HI use the mapping in FVSB internal rules. Existing booking and audit records stay with their rotation.</p>
        <p>HarborFlow trial workspaces use fictional or de-identified records.</p>
        ${field('revision','Revision date',item.revision,'date','required')}`;
      case 'person':return field('name','Name',item.name,'text','required')+field('company','Company',item.company)+field('position','Position',item.position)+
        select('classification','Classification',personnelTypes,item.classification)+field('nationality','Nationality code',item.nationality)+note('notes','Operations remarks',item.notes)+
        field('offsignDelay','Individual off-signer travel delay (days)',item.offsignDelay ?? '','number','min="0" max="14"')+
        field('offsignReason','Travel exception reason',item.offsignReason,'text','maxlength="500"');
      case 'rotation':return field('date','Rotation date',item.date || chosenDay,'date','required')+note('notes','Remarks',item.notes);
      case 'intake':return field('inbound','Inbound list received',item.intake?.inbound,'date')+field('outbound','Outbound list received',item.intake?.outbound,'date')+
        field('pic','Operations PIC',item.intake?.pic);
      case 'emergency':return select('personId','Personnel',emptyOption(rosterChoices(),'Not yet specified'),item.personId)+
        field('location','Incident location',item.location,'text','required')+field('facility','Facility selected for this incident',item.facility)+
        field('pic','Emergency PIC',item.pic)+select('status','Status',['Open','Coordinating','Resolved'],item.status)+
        note('remarks','Coordination notes',item.remarks)+note('outcome','Response outcome',item.outcome);
      case 'movement':return select('personId','Personnel',rosterChoices(),item.personId)+select('direction','Direction',movementTypes,item.direction)+
        `<fieldset><legend>Services required</legend>${serviceTypes.map(t=>check('service',t,item.services?.includes(t)).replace('name="service"','name="service" value="'+t+'"')).join('')}</fieldset>
        <fieldset><legend>Individual exceptions</legend>${serviceTypes.map(t=>check('skip',t,item.exceptions?.skipServices?.includes(t)).replace('name="skip"','name="skip" value="'+t+'"')).join('')}</fieldset>`+
        field('travelDate','Exception travel date',item.exceptions?.travelDate,'date')+field('departureAfter','Exception earliest departure',item.exceptions?.departureAfter,'time')+
        note('reason','Exception reason',item.exceptions?.reason)+check('active','Active in the round',item.active!==false);
      case 'task':return (item.id?`<p>${esc(item.title)}</p>`:field('title','Task title','','text','required')+select('movementId','Movement',movementChoices(item.rotationId),item.movementId)+
        check('mandatory','Mandatory preparation')+check('compliance','Compliance evidence required'))+
        select('status','Status',statuses,item.status)+select('priority','Priority',['Low','Normal','High','Urgent'],item.priority||'Normal')+
        field('pic','Assigned PIC',item.pic)+field('due','Due date',item.due,'date')+field('followUp','Follow-up date',item.followUp,'date')+
        select('externalContact','External contact',contactChoices(),item.externalContact)+
        `<fieldset><legend>Dependencies</legend>${state().tasks.filter(t=>t.rotationId===item.rotationId&&t.id!==item.id&&!t.withdrawn).map(t=>
          check('dependency',esc(t.title),item.dependencies?.includes(t.id)).replace('name="dependency"','name="dependency" value="'+esc(t.id)+'"')).join('')||'<small>No other tasks</small>'}</fieldset>`+
        note('remarks','Remarks',item.remarks)+
        (item.requiresAttachment?'<p>ต้องแนบหลักฐานก่อนยืนยันหรือปิดรายการ</p>':'')+
        (item.completion?`<p>Completed ${esc(item.completion)}</p>`:'')+
        (item.id?`<div class="fv-actions">${button('Audit history','task-history',item.id)}${editable() && (item.evidenceCategory!=='personal'||record.grant.personal) && (item.documentKind!=='Medical'&&item.workflow!=='Medical'||record.grant.medical)?button('Attach evidence','task-document',item.id):''}
          ${state().documents.filter(d=>d.taskId===item.id&&d.file).map(d=>attachment(d.id,d.label)).join('')}</div>`:'');
      case 'booking':return select('rotationId','Rotation',roundChoices(),item.rotationId)+
        select('movementId','Movement',movementChoices(item.rotationId),item.movementId)+select('type','Service',serviceTypes,item.type)+
        field('date','Service date',item.date||state().rotations.find(r=>r.id===item.rotationId)?.date||today,'date','required')+field('time','Time',item.time,'time')+
        field('vendor','Vendor',item.vendor,'text','list="fv-hotel-options"')+
        `<datalist id="fv-hotel-options">${(state().policy.outboundHotels || defaultPolicy.outboundHotels).map(hotel=>`<option value="${esc(hotel)}"></option>`).join('')}</datalist>`+
        field('reference','Reference',item.reference)+select('contactId','External contact',contactChoices(),item.contactId)+
        select('status','Status',['Planned','Requested','Confirmed','Completed','Cancelled'],item.status)+
        field('cost','Cost',currencyInput((item.cost??0)/100),'number','min="0" step="0.01"')+select('currency','Currency',['THB','USD','SGD','EUR','GBP'],item.currency||'THB')+
        check('consolidated','Training costs consolidated',item.consolidated)+note('remarks','Remarks',item.remarks)+
        `<fieldset class="fv-book-details" data-booking-details>${bookingDetailsFields(item.type || 'Flight',item,movement(item.movementId))}</fieldset>`;
      case 'contact':return field('name','Name',item.name,'text','required')+field('organization','Organization',item.organization)+field('role','Role',item.role)+
        select('workflowRole','Workflow contact',emptyOption(workflowContacts,'No default workflow'),item.workflowRole)+
        field('email','Email',item.email,'email')+field('phone','Phone',item.phone,'tel')+note('remarks','Remarks',item.remarks);
      case 'document':return select('personId','Personnel',emptyOption(rosterChoices()),item.personId)+
        select('kind','Type',['Attachment','Training',...(record.grant.medical?['Medical']:[]),...(record.grant.personal?['Visa','Work Permit','Urgent Work Permit','Personal']:[])],item.kind)+
        field('issuedOn','Issue date',item.issuedOn,'date')+field('expiry','Expiry date',item.expiry,'date')+
        field('label','Document reference',item.label,'text','required')+
        '<label>File (PDF, PNG, JPEG up to 2 MB)<input type="file" name="file" accept=".pdf,.png,.jpeg,.jpg"></label>';
      case 'recurring':return field('service','Service','TrueVisions','text','required')+
        field('year','Renewal year',today.slice(0,4),'number','min="2000" max="2099"')+
        field('month','Month for other services',state().policy.trueVisionsMonth,'number','min="1" max="12"')+
        field('day','Day for other services',state().policy.trueVisionsDay,'number','min="1" max="28"');
      case 'recurring-charge':return field('reference','Invoice reference',item.invoice?.reference,'text','required')+
        field('amount','Amount',currencyInput((item.invoice?.amount || 0)/100),'number','min="0" step="0.01" required')+
        select('currency','Currency',['THB','USD','SGD','EUR','GBP'],item.invoice?.currency || 'THB');
      case 'financial':return select('rotationId','Rotation',roundChoices(),item.rotationId)+select('bookingId','Linked booking',bookChoices(),item.bookingId)+
        field('vendor','Vendor',item.vendor,'text','required')+field('reference','Invoice / reconciliation ref',item.reference)+
        field('amount','Amount',currencyInput((item.amount??0)/100),'number','min="0" step="0.01"')+select('currency','Currency',['THB','USD','SGD','EUR','GBP'],item.currency||'THB')+
        select('status','Status',['Pending','Reconciled'],item.status)+note('remarks','Remarks',item.remarks);
      case 'policy':return note('policy','Internal policy JSON',JSON.stringify({...defaultPolicy,...state().policy},null,2));
      case 'grant':return field('login','GitHub login','','text','required')+field('confirmLogin','Confirm exact GitHub login','','text','required')+
        select('role','Role',['viewer','coordinator','revoke'])+check('personal','Personal and permit documents')+
        check('medical','Medical documents')+check('finance','Reconciliation and finance');
      default:return '';
    }
  }
  function suggestBooking() {
    const controls=dialog.querySelector('form').elements;
    const r=state().rotations.find(r=>r.id===controls.rotationId.value);
    const m=movement(controls.movementId.value);
    const p={...defaultPolicy,...state().policy};
    if (!r) return;
    const defaults=m && controls.type.value==='Flight' ? flightPlan(p,r.date,m,person(m.personId)) : null;
    if (!controls.date.dataset.edited) controls.date.value=defaults?.travelDate || r.date;
    if (!controls.time.dataset.edited) controls.time.value=defaults?.departureAfter || '';
    const accommodation=m && controls.type.value==='Hotel' ? hotelPolicy(p,m,person(m.personId)) : null;
    const roles={Flight:'flight',Training:'training',Transportation:'transfer',Hotel:m?.direction==='Inbound'&&person(m.personId)?.classification==='Crew'?'hotel':''};
    const contact=state().contacts.find(c=>c.workflowRole && c.workflowRole===roles[controls.type.value]);
    if (!controls.contactId.dataset.edited) controls.contactId.value=contact?.id || '';
    if (!controls.vendor.dataset.edited) controls.vendor.value=accommodation?.hotel || (controls.type.value==='Meals'?p.mealsCompany:contact?.organization || '');
    if (controls.payer && !controls.payer.dataset.edited) controls.payer.value=accommodation?.roomPayer || p.outboundCompany;
    controls.vendor.setAttribute('list',controls.type.value==='Hotel'?'fv-hotel-options':'');
  }
  function showForm(kind,item={}) {
    form={kind,item};
    const lock=!editable() || ['task','booking','financial'].includes(kind) && item.id &&
      state().rotations.find(r=>r.id===item.rotationId)?.phase==='Closed';
    dialog.innerHTML=`<form><div class="fv-bar"><h2 id="fv-dialog-title">${titles[kind]}</h2><button type="button" class="secondary" data-fv="close-dialog">Close</button></div>
      <fieldset class="fv-form">${formFields(kind,item)}</fieldset><div class="fv-notice fv-error" role="alert"></div>
      ${lock?'':'<button class="primary" type="submit">Save</button>'}</form>`;
    if (!dialog.open) dialog.showModal();
    if (kind==='booking' && !item.id) suggestBooking();
  }
  async function command(action,input) {
    if (saving) return false;
    saving=true;
    const submit=dialog.querySelector('[type=submit]');
    if (submit) submit.disabled=true;
    try {
      const value=await api('fvsb.command',{}, {action:'fvsb.command',revision:record.revision,command:{action,input}});
      if (value.state) record=value;
      if (action==='rotation') {rotationId=value.result.id;view='rotation';}
      if (action==='emergency') {view='documents';query='';statusFilter='';}
      if (action==='import') {
        month=state().schedule.months.includes(month)?month:state().schedule.months.find(m=>m>=today.slice(0,7))||state().schedule.months.at(-1);
        view='planner';
      }
      if (dialog.open) dialog.close();
      render();
      say('Saved');
      if (view==='activity'||view==='access') await loadAux();
      return true;
    } catch(error) {
      const notice=dialog.open?dialog.querySelector('[role=alert]'):null;
      if (notice) notice.textContent=error.message;
      else say(error.message,true);
      return false;
    } finally {saving=false;if (submit?.isConnected) submit.disabled=false;}
  }
  dialog.addEventListener('submit',async(event)=>{
    event.preventDefault();
    if (!form || saving || !editable()) return;
    const {kind,item}=form;
    const data=new FormData(event.target);
    const input=Object.fromEntries(data);
    if (item.id) input.id=item.id;
    if (item.rotationId && !input.rotationId) input.rotationId=item.rotationId;
    try {
      if (kind==='import') return await command('import',{...item,revision:input.revision});
      if (kind==='flow') return await command('flow',{rotationId:item.id,step:Number(input.step),title:input.title,note:input.note});
      if (kind==='intake') input.rotationId=item.id;
      if (kind==='checklist') {
        const entries=Array.from(event.target.querySelectorAll('[name="checklist-title"]'),entry=>({id:entry.dataset.taskId,title:entry.value}));
        return await command('checklist',{rotationId:item.id,entries});
      }
      if (kind==='policy') return await command('policy',JSON.parse(input.policy));
      if (kind==='grant') for (const k of ['personal','medical','finance']) input[k]=data.has(k);
      if (kind==='movement') {
        input.services=data.getAll('service');input.active=data.has('active');
        input.exceptions={travelDate:input.travelDate,departureAfter:input.departureAfter,reason:input.reason,skipServices:data.getAll('skip')};
      }
      if (kind==='task') {
        input.dependencies=data.getAll('dependency');input.mandatory=data.has('mandatory');input.compliance=data.has('compliance');
      }
      if (kind==='person') input.offsignDelay=input.offsignDelay===''?null:Number(input.offsignDelay);
      if (kind==='booking') {
        input.cost=minorUnits(input.cost);
        input.consolidated=data.has('consolidated');
        input.details={checkIn:input.checkIn,checkOut:input.checkOut,payer:input.payer,transfer:data.has('transfer'),
          course:input.course,hotelCost:minorUnits(input.hotelCost),flightCost:minorUnits(input.flightCost),certificateId:input.certificateId,
          pickup:input.pickup,destination:input.destination};
      }
      if (['financial','recurring-charge'].includes(kind)) input.amount=minorUnits(input.amount);
      if (kind==='recurring') for (const k of ['year','month','day']) input[k]=Number(input[k]);
      if (kind==='document') {input.taskId=item.taskId||'';input.file=await fileBody(input.file);}
      await command(kind,input);
    } catch(error) {dialog.querySelector('[role=alert]').textContent=error.message;}
  });
  root.addEventListener('click',event=>{
    const target=event.target.closest('button[data-fv]');
    if (!target) return;
    const {fv:action,id}=target.dataset;
    if (action==='reload') {void load();return;}
    if (!record) return;
    switch(action) {
      case 'view': historyFor='';go(id);break;
      case 'week':week=plus(week,7*Number(id));renderBody();break;
      case 'round-day':openDay(id);break;
      case 'view-plan':month=id.slice(0,7);go('planner');break;
      case 'new-rotation':showForm('rotation',{date:id});break;
      case 'edit-intake':if (rotation()?.id===id) showForm('intake',rotation());break;
      case 'new-emergency':if (record.grant.medical && editable()) showForm('emergency');break;
      case 'edit-emergency': {
        const job=(state().emergencies || []).find(item=>item.id===id);
        if (job) showForm('emergency',job);
        break;
      }
      case 'new-person':showForm('person');break;
      case 'edit-person':if (person(id)) showForm('person',person(id));break;
      case 'new-movement':
        if (!state().people.length) {say('Add personnel or import Excel first',true);go('people');break;}
        showForm('movement',{rotationId:id});break;
      case 'edit-movement':if (movement(id)) showForm('movement',movement(id));break;
      case 'new-task':showForm('task',{rotationId:id});break;
      case 'edit-task':{const task=state().tasks.find(t=>t.id===id);if(task)showForm('task',task);break;}
      case 'edit-flow':case 'edit-checklist': {
        const r=rotation();
        if (r?.id===id && r.phase!=='Closed' && editable()) showForm(action==='edit-flow'?'flow':'checklist',r);
        break;
      }
      case 'add-check-entry': {
        const entries=dialog.querySelector('[data-checklist-entries]');
        if (entries && entries.children.length<40) {
          entries.insertAdjacentHTML('beforeend',checklistEntry());
          entries.lastElementChild.querySelector('input').focus();
        }
        break;
      }
      case 'remove-check-entry': {
        const row=target.closest('.fv-check-entry');
        const next=row?.nextElementSibling || row?.previousElementSibling;
        row?.remove();
        (next?.querySelector('input') || dialog.querySelector('[data-fv="add-check-entry"]'))?.focus();
        break;
      }
      case 'generate':void command('generate',{rotationId:id});break;
      case 'advance':{const next=phases[phases.indexOf(rotation()?.phase)+1];if(next)void command('phase',{rotationId:id,phase:next});break;}
      case 'new-booking':case 'new-financial': {
        if (!state().rotations.length) {say('Create or import a rotation first',true);break;}
        showForm(action==='new-booking'?'booking':'financial',{rotationId:id||state().rotations[0].id});break;
      }
      case 'edit-booking':{const b=state().bookings.find(b=>b.id===id);if(b)showForm('booking',b);break;}
      case 'edit-financial':{const f=state().financial.find(f=>f.id===id);if(f)showForm('financial',f);break;}
      case 'new-document':showForm('document');break;
      case 'task-document':{
        const t=state().tasks.find(t=>t.id===id);
        if(t)showForm('document',{taskId:id,personId:movement(t.movementId)?.personId,kind:t.evidence ||
          (t.evidenceCategory==='personal'?'Personal':t.workflow==='Medical'?'Medical':t.documentKind)});break;
      }
      case 'task-history':dialog.close();historyFor=id;go('activity');break;
      case 'all-activity':historyFor='';events=[];void loadAux();break;
      case 'new-contact':showForm('contact');break;
      case 'edit-contact':{const c=state().contacts.find(c=>c.id===id);if(c)showForm('contact',c);break;}
      case 'new-recurring':showForm('recurring');break;
      case 'new-recurring-charge': {
        const service=state().recurring.find(item=>item.id===id);
        if (service && canFinance() && editable()) showForm('recurring-charge',service);
        break;
      }
      case 'edit-policy':showForm('policy');break;
      case 'new-grant':showForm('grant');break;
      case 'close-dialog':dialog.close();break;
    }
  });
  root.addEventListener('input',event=>{
    if (form?.kind==='booking' && event.target.closest('dialog') && ['date','time','vendor','payer','contactId'].includes(event.target.name)) {
      event.target.dataset.edited='true';
    }
    if (event.target.name!=='fv-search') return;
    const caret=event.target.selectionStart;
    query=event.target.value;renderBody();
    const search=find('[name="fv-search"]');search?.focus();search?.setSelectionRange(caret,caret);
  });
  root.addEventListener('change',async(event)=>{
    const element=event.target;
    if (element.hasAttribute('data-fv-extra-check')) {
      const task=customChecklist(state(),rotationId).find(entry=>entry.id===element.dataset.fvExtraCheck);
      const checked=element.checked;
      if (!task || !editable()) {element.checked=!checked;return;}
      element.disabled=true;
      if (!await command('task',{...task,status:checked?'Completed':'Not Started'})) {
        element.checked=task.status==='Completed';
        element.disabled=false;
      }
      return;
    }
    if (element.hasAttribute('data-fv-upload')) {
      const file=element.files?.[0];element.value='';
      if (!file||!editable()) return;
      try {
        const parsed=await readFvsbSchedule(file,{includePeople:true});
        const stamp=file.name.match(/Updated\s+(\d{1,2})\s+([a-z]+)\s+(\d{4})/i);
        const timestamp=stamp?Date.parse(stamp.slice(1).join(' ')+' UTC'):NaN;
        showForm('import',{people:parsed.people,months:parsed.months,source:file.name,revision:Number.isFinite(timestamp)?iso(timestamp):today});
      } catch(error) {say(error.message,true);}
    } else if (element.name==='fv-month' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(element.value)) {
      month=element.value;renderBody();
    } else if (element.name==='fv-rotation') {
      rotationId=element.value;chosenDay=rotation()?.date||chosenDay;renderBody();
    } else if (element.name==='fv-filter') {
      statusFilter=element.value;renderBody();find('[name="fv-filter"]')?.focus();
    } else if (element.name==='step' && form?.kind==='flow') {
      const selected=flowForRotation(form.item)[Number(element.value)];
      element.form.elements.title.value=selected.title;
      element.form.elements.note.value=selected.note;
    } else if (form?.kind==='booking' && ['rotationId','movementId','type'].includes(element.name)) {
      if (element.name==='rotationId') dialog.querySelector('[name="movementId"]').innerHTML=opts(movementChoices(element.value),'');
      const controls=element.form.elements;
      const fields=dialog.querySelector('[data-booking-details]');
      if (element.name==='type') fields.innerHTML=bookingDetailsFields(controls.type.value,form.item,movement(controls.movementId.value));
      if (element.name!=='type' && controls.type.value==='Training' && controls.certificateId) {
        const selected=movement(controls.movementId.value);
        const choices=emptyOption(Object.fromEntries(state().documents.filter(d=>d.kind==='Training'&&selected?.personId===d.personId)
          .map(d=>[d.id,d.label+(d.expiry?' · expires '+d.expiry:'')])),'No certificate');
        controls.certificateId.innerHTML=opts(choices,controls.certificateId.value);
      }
      if (!form.item.id) suggestBooking();
    }
  });
  booted.set(section,load);
  void load(targetDate);
}
