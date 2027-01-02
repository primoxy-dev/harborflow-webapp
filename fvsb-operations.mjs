import {relatedTraining,outcome,clashes,planCrew} from './lib/fv-plan.mjs';
import {programs,hospital,reportStatus,medicalDate,expiryWarning} from './lib/fvsb-medical.mjs';
import {adaptiveSync,batchMs,recentReads} from './lib/adaptive-sync.mjs';
import {mergeChanges} from './lib/fvsb-sync.mjs';
import {plannerWindow,plannerUploadDue,candidates,rosterDiff,plannerNumbers,ordinal,duplicateHO,mergeRoster} from './lib/fvsb-planning.mjs';
import {kantaryMonths,kantaryRows,hotelDraft,formattedBody,isHotel,hotelKey,hotelLabels,placeSuggestions} from './lib/fvsb-hotel.mjs';
import {applyFvsb,mealPolicy,invoiceBookingTypes} from './lib/fvsb-model.mjs';
import {flightOptionsFromText,flightOptionText,flightWindow} from './lib/fvsb-service-flow.mjs';
import {parseFlightLine,checkProgress,individualServices,airportLeg,routeDiffers,routeText,passengerTicket,transportDefaults,flightTickets,ticketBooking,invoiceFlight,invoiceFlightText} from './lib/fvsb-service-flow.mjs';
import {courses as certCourses,rotationTraining} from './lib/fv-certificates.mjs';
import {rotationTimeline,calendarRows} from './lib/fvsb-timeline.mjs';
import {readFvsbSchedule} from './fpso-schedule.mjs';
import {actionsRequired,flightPlan,flightWarnings,hotelPolicy,defaultPolicy,readiness,statuses,movementTypes,personnelTypes,serviceTypes,phases,flowForRotation,customChecklist} from './lib/fvsb-model.mjs';
import {workflowContacts} from './lib/fvsb-workflows.mjs';
import {medicalFiles,medicalHtml,medicalResend,outlookWebDraft,flightHeaders,quoteChoices,quoteBody,withDefaultCc,isCrewManifest,manifestDirection,joiningDraft,composeRotationEmail,emailTemplates,emailTemplatesByStep,exportRotationEmail} from './lib/fvsb-mail.mjs';

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const dayMs=86400000;
const iso=time=>new Date(time).toISOString().slice(0,10);
const plus=(date,n)=>iso(Date.parse(date)+n*dayMs);
const shortDate=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
const weekdayName=new Intl.DateTimeFormat('en-GB',{weekday:'short',timeZone:'UTC'});
const importMonths='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const importDate=value=>{
  const parts=/^(\d{4})-(0[1-9]|1[0-2])-(\d{2})$/.exec(value);
  return parts?parts[3]+'-'+importMonths[Number(parts[2])-1]+'-'+parts[1]:'—';
};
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
const titles={confirmImport:'ตรวจสอบผลต่างก่อนนำเข้า',heli:'Helicopter flight',outcome:'Passenger status',review:'Submit for finance review',reopen:'Reopen rotation',limits:'Approval threshold',import:'Review Excel schedule',person:'Personnel profile',rotation:'Rotation',movement:'Crew movement',
  task:'Checklist task',booking:'Service booking',contact:'Contact',document:'Private document or expiry record',
  recurring:'Recurring service',financial:'Reconciliation line',policy:'FVSB internal rules',grant:'Named FVSB access',
  flow:'แก้ไข Flow',checklist:'แก้ไข Checklist',intake:'รับ Crew List',emergency:'Emergency Job','recurring-charge':'Record renewal invoice',
  email:'Compose email'};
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
async function fileBody(file,limit=2*1024*1024) {
  if (!file?.size) return null;
  if (file.size>limit) throw Error('Choose a PDF, PNG or JPEG up to 2 MB');
  const bytes=new Uint8Array(await file.arrayBuffer());
  let binary='';
  for (let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return {name:file.name,data:btoa(binary)};
}

import {flightInvoices,invoiceTotals,plannerInvoices} from './lib/fvsb-invoices.mjs';
export function openFvsbOperations(section,targetDate='',resume=null) {
  if (booted.has(section)) return booted.get(section)(targetDate,resume);
  addStyles();
  section.innerHTML=`<div class="fvsb-app"><header class="panel fv-header" style="display:none"><div><h2>FVSB Operations</h2><p>Bualuang · Crew Change</p></div>
    <div class="fv-actions" data-fv-actions></div></header><nav class="fv-nav" aria-label="FVSB Operations" data-fv-nav></nav>
    <div class="fv-notice" data-fv-message role="status"></div><div data-fv-body></div><dialog aria-labelledby="fv-dialog-title" data-fv-dialog></dialog></div>`;
  const root=section.firstElementChild;
  const find=selector=>root.querySelector(selector);
  const dialog=find('[data-fv-dialog]');
  const body=find('[data-fv-body]');
  const thaiDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'});
  let today=thaiDay.format(new Date());
  const lookups=recentReads();
  function clearLookups(){lookups.clear();ticketReads.clear();}
  let record=null, loading=false, saving=false, requestId=0;
  const hiddenColumns=new Set();
  function columnToggle(key,label){
    const hidden=hiddenColumns.has(key);
    return '<button type="button" class="fv-col-toggle" data-fv="planner-column" data-id="'+key+'" aria-pressed="'+!hidden+'" aria-label="'+(hidden?'แสดง ':'ซ่อน ')+label+'"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>'+(hidden?'<path d="M3 3L21 21"/>':'')+'</svg>'+label+'</button>';
  }
  let widePlanner=false,resetCalendar=true;
  let view='planner', month=today.slice(0,7), chosenDay=today, week=plus(today,-((new Date(today).getUTCDay()+6)%7));
  let rotationId='', query='', statusFilter='', events=[], grants=[], historyFor='', form=null;
  const emailEdits=new Map(),lastSelection=new Map();
  let composer=null;
  const mailFiles=new Map();
  const rotationDrafts=r=>(state().emailDrafts||[]).filter(d=>d.rotationId===r.id&&(!d.movementId||movement(d.movementId)?.active));
  const state=()=>record.state;
  const editable=()=>['owner','coordinator'].includes(record?.grant.role);
  const canFinance=()=>record?.grant.finance===true;
  const financeEditor=()=>['finance','owner'].includes(record?.grant.role);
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
      clearLookups();record=null;
      emailEdits.clear();mailFiles.clear();lastSelection.clear();composer=null;
      root.insertBefore(find('[data-fv-nav]'),body);
      find('.fv-header').append(find('[data-fv-actions]'));
      find('[data-fv-actions]').innerHTML='';
      find('[data-fv-nav]').innerHTML='';
    }
    body.innerHTML=`<section class="panel"><h2>FVSB Operations</h2><p>${esc(error.message)}</p>
      <div class="fv-actions">${error.status===401?'<a class="secondary" href="/api/auth?mode=start">Sign in with GitHub</a>':''}
      ${button('Reload','reload')}</div></section>`;
  };
  let hydrating=null, polling=false;
  function plannerParams(){
    return {month,today};
  }
  // Expand the read-only calendar before opening a detail or making a change.
  async function ensureDetails(){
    if(!record?.state?.summary)return !!record;
    if(hydrating)return hydrating;
    const start=record;
    hydrating=api('fvsb.state').then(next=>{
      if(record!==start)return false;
      record=next;
      if(next.scope!==start.scope){clearLookups();emailEdits.clear();mailFiles.clear();lastSelection.clear();render();return false;}
      return true;
    }).catch(error=>{showError(error);return false;}).finally(()=>{hydrating=null;});
    return hydrating;
  }
  const idle=()=>record&&!loading&&!saving&&!hydrating&&!document.hidden&&root.getClientRects().length&&
    !dialog.open&&!composer&&!invoiceEdit&&!readingWorkbook&&!stayDrafts.size&&!checksPending.size&&
    !root.querySelector('details[open],form[data-dirty]')&&
    !root.contains(document.activeElement?.closest('input,textarea,select,[contenteditable]')||null)&&
    ['planner','rotation','hotelInvoices','transportInvoices','invoices'].includes(view);
  async function pollWorkspace(){
    if(polling||!idle()||!record.scope||!record.revision)return;
    const start=record,page=view,period=month;
    polling=true;
    try{
      const next=await api('fvsb.state',{base:start.revision,scope:start.scope,...(start.state.summary?plannerParams():{})});
      if(next.unchanged||record!==start||view!==page||period!==month||!idle())return;
      if(next.scope!==start.scope){
        clearLookups();emailEdits.clear();mailFiles.clear();lastSelection.clear();
        view='planner';rotationId='';
      }
      record=mergeChanges(start,next);
      if(view==='rotation'&&!rotation())view='planner';
      render();
    }catch(error){
      if(record===start&&[401,403].includes(error.status))showError(error);
    }finally{polling=false;}
  }
  async function submitChange(change){
    const start=record;
    const next=await api('fvsb.command',{}, {action:'fvsb.command',revision:start.revision,scope:start.scope,
      delta:!!start.scope&&!start.state.summary,command:change});
    return mergeChanges(start,next);
  }
  async function load(on='',position=null) {
    if(position){resume=position;query='';statusFilter='';}
    if (on) {
      chosenDay=on;
      month=on.slice(0,7);
      rotationId='';
      view='rotation';
      query='';
      statusFilter='';
    }
    if (loading||saving) return;
    loading=true;
    try {
      const calendar=!on&&(resume?.view||view)==='planner';
      const params=calendar?{month:resume?.month||month,today}:{};
      // Only reuse an identical projection. Never patch a calendar into a full workspace.
      const cached=record?.state;
      const compatible=calendar?cached?.summary&&cached.month===params.month&&cached.today===today:
        cached&&!cached.summary;
      if(compatible&&record.scope&&record.revision&&!dialog.open&&!composer&&!invoiceEdit&&!stayDrafts.size){
        params.scope=record.scope;
        params.base=record.revision;
      }
      const next=await api('fvsb.state',params);
      if(!next.unchanged)record=mergeChanges(record,next);
      clearLookups();
      if(invoiceEdit&&(!canFinance()||record.revision!==invoiceEdit.revision)){
        invoiceEdit=null;say('ข้อมูลเปลี่ยนแล้ว กรุณาตรวจรายการก่อนแก้ไขอีกครั้ง',true);
      }
      if(resume&&!on){
        const pos=resume;
        resume=null;
        const pages=['invoices','hotelInvoices','transportInvoices','planner','rotation','people','search','mine','alerts','dashboard','services','documents','contacts','recurring','activity',
          ...(canFinance()?['finance']:[]),...(owner()?['access','policy']:[])];
        if(pages.includes(pos.view))view=pos.view;
        if(/^20\d\d-(0[1-9]|1[012])$/.test(pos.month))month=pos.month;
        if(view==='rotation'){
          const round=state().rotations.find(r=>r.id===pos.rotationId);
          if(!round)view='planner';
          else {
            chosenDay=round.date;rotationId=round.id;
            const selected=state().movements.find(m=>m.active&&m.rotationId===round.id&&m.id===pos.person);
            if(Number.isInteger(pos.step)&&pos.step>=0&&pos.step<=notifyCrew)
              Object.assign(timeline,{rotation:round.id,step:pos.step,person:selected?.id||'',service:serviceTypes.includes(pos.service)?pos.service:'',filter:'all'});
            const saved=editable()&&rotationDrafts(round).find(d=>d.id===pos.draftId);
            if(saved)openEmail(round,saved.step,saved.template,saved.movementId,saved.bookingId,false,saved.hotelMonth||round.date.slice(0,7));
          }
        }
      }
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
    composer=null;
    if(next!=='planner')widePlanner=false;
    if (view!==next) {query='';statusFilter='';}
    if(next==='planner'&&view!=='planner'){month=today.slice(0,7);resetCalendar=true;}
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
    const tools=find('[data-fv-actions]');
    find('.fv-header').append(tools);
    find('[data-fv-actions]').innerHTML=button('Refresh','reload')+
      (editable()?'<label class="fv-file" title="คลิกหรือลากไฟล์ .xlsx มาวาง">Import Excel · ลากวางได้<input type="file" accept=".xlsx" data-fv-upload></label>':'');
    find('[data-fv-nav]').innerHTML=`<button type="button" data-fv="view" data-id="planner" aria-current="${view==='planner'?'page':'false'}">Monthly crew planner</button>`+
      (canFinance()?'<button type="button" data-fv="view" data-id="invoices" aria-current="'+(view==='invoices'?'page':'false')+'">Travel Cue · Invoice</button>':'')+
      (canFinance()?['hotelInvoices','transportInvoices'].map(id=>'<button type="button" data-fv="view" data-id="'+id+'" aria-current="'+(view===id?'page':'false')+'">'+(id==='hotelInvoices'?'Hotel':'Transportation')+' Invoice</button>').join(''):'')+
      select('fv-tools','',{'':'เครื่องมือ FVSB',search:'Search FVSB',mine:'My tasks',alerts:'Notifications',dashboard:'Weekly overview',people:'Personnel',services:'Bookings',documents:'Documents',contacts:'Contacts',recurring:'Recurring services',...(canFinance()?{finance:'Finance'}:{}),activity:'Activity',...(owner()?{access:'Access',policy:'Internal rules'}:{})},view);
    find('[name="fv-tools"]').setAttribute('aria-label','FVSB tools');
    if (view==='rotation' && rotation()) find('[data-fv-nav]').append(tools);
    renderBody();
  }
  function renderBody() {
    if(view==='planner'&&record?.state.summary&&(state().month!==month||state().today!==today)){
      if(!loading)void load();else queueMicrotask(()=>{if(!loading&&record?.state.summary)void load();});
      return;
    }
    if (!record) return;
    if(composer&&(!editable()||view!=='rotation'||composer.rotationId!==rotationId))composer=null;
    const wide=body.querySelector('.fv-month-scroll');
    const anchor=wide&&!resetCalendar?firstCalendarDay(wide):null;
    const pages={search:worklist,mine:worklist,alerts:worklist,dashboard,planner,rotation:roundPage,people:peoplePage,services:servicesPage,documents:documentsPage,
      contacts:contactsPage,recurring:recurringPage,invoices:invoicePage,hotelInvoices:()=>serviceLedger('Hotel'),transportInvoices:()=>serviceLedger('Transportation'),finance:financePage,activity:activityPage,policy:policyPage,access:accessPage};
    const nav=find('[data-fv-nav]');
    if(body.contains(nav))root.insertBefore(nav,body);
    body.innerHTML=pages[view]();
    const tools=body.querySelector('.fv-planner-wide .fv-bar > .fv-actions');
    if(tools){
      for(const item of body.querySelectorAll('.fv-invoice-key,.fv-upload-due'))tools.prepend(item);
    }
    const menu=body.querySelector('.fv-planner-menu');
    // Keep the shell hidden until the restored view owns its navigation.
    find('.fv-header').style.display=menu||body.querySelector('.fv-round-title')?'none':'';
    if(menu){
      nav.append(find('[data-fv-actions]'));
      menu.append(nav);
      menu.addEventListener('keydown',event=>{
        if(event.key==='Escape'){
          event.stopPropagation();
          menu.open=false;
          menu.querySelector('summary').focus();
        }
      });
    }
    for(const f of body.querySelectorAll('form[data-stay]')){
      const key=timeline.person+':'+f.dataset.stay;
      const draft=stayDrafts.get(key);
      if(draft){
        f.closest('details').open=true;
        for(const [k,v] of Object.entries(draft))f.elements.namedItem(k).value=v;
      }
      mountStayDates(f,f.dataset.stay);
      mountStayPlaces(f,f.dataset.stay);
      f.oninput=()=>stayDrafts.set(key,Object.fromEntries(new FormData(f)));
    }
    const scheduleBox=find('[data-training-plans]');
    if(scheduleBox)void fillPlanSessions(scheduleBox);
    const training=find('[data-training-summary]');
    if(training)void fillTraining(training,find('[data-training-items]'));
    else lookups.clear();
    const airport=find('[data-fv-airport]');if(airport)void fillRoute(airport);
    root.querySelectorAll('[data-ticket-card]').forEach(fillTicketCard);
    // Keep identifiers only. Resolve them against the freshly authorized workspace on reload.
    const position={view,month};
    if(view==='rotation'&&rotation()){
      const saved=composer&&rotationDrafts(rotation()).find(d=>draftKey(d)===draftKey(composer));
      Object.assign(position,{rotationId,step:timeline.step,person:timeline.person,service:timeline.service,draftId:saved?.id});
    }
    section.dispatchEvent(new CustomEvent('harborflow:position',{bubbles:true,detail:position}));
    const roundMenu=body.querySelector('[data-round-menu]');
    if(roundMenu)roundMenu.append(nav);
    const current=body.querySelector('.fv-stop:has([aria-current="step"])');
    if (current && current.parentElement.scrollWidth>current.parentElement.clientWidth) {
      const rail=current.parentElement;
      rail.scrollLeft=current.offsetLeft-(rail.clientWidth-current.clientWidth)/2;
    }
    const scroller=body.querySelector('.fv-month-scroll');

    plannerObserver.disconnect();
    if(view==='planner'&&scroller){scroller.dataset.anchor=anchor||today;resetCalendar=false;plannerObserver.observe(scroller);resizePlanner();}
    if(view==='planner'||view==='alerts')refreshPlannerDay();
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
  function roomingList(key){
    const rows=[['No.','Name','Telephone','Company Name','Check-in','Check-out','Total night','Offshore Trip','Remark']];
    for(const r of state().rotations.filter(r=>r.date.startsWith(key)).sort((a,b)=>a.date.localeCompare(b.date))){
      for(const m of state().movements.filter(m=>m.active&&m.rotationId===r.id&&m.direction===state().policy.hoDirection&&m.services.includes('Hotel'))){
        const p=person(m.personId);
        if(p.classification!=='Crew')continue;
        const b=state().bookings.find(b=>b.type==='Hotel'&&b.status!=='Cancelled'&&(b.movementId===m.id||b.members?.includes(m.id)));

        const start=b?.details?.checkIn||plus(r.date,-1),end=b?.details?.checkOut||r.date;
        rows.push([rows.length,p.name,p.phone,p.company,start,end,(Date.parse(end)-Date.parse(start))/dayMs,r.date,b?.remarks]);
      }
    }

    if(rows.length===1)return say('ไม่มีรายชื่อ HO ที่ต้องจัดโรงแรมในเดือนนี้');
    const a=document.createElement('a');
    a.href=URL.createObjectURL(window.HarborFlowSummaryReport.roomingWorkbook(rows));
    a.download='FVSB-HO-'+key+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  }
  function workItems(){
    const due=actionsRequired(state(),today);
    const mine=state().tasks.filter(t=>record.login&&t.pic?.toLowerCase()===record.login.toLowerCase()&&!t.withdrawn&&!['Completed','Confirmed','Cancelled','Not Applicable'].includes(t.status));
    const numbers=plannerNumbers(state());
    const overdue=(state().emailDrafts||[]).filter(d=>d.mailStatus!=='Confirmed'&&d.followUp&&d.followUp<=today);
    const conflicts=state().rotations.filter(r=>numbers.get(r.id)?.conflict);
    return {due,mine,numbers,conflicts,overdue,count:Number(plannerUploadDue(state().revisions,today))+overdue.length+due.tasks.length+due.expiries.length+due.flights.length+conflicts.length};
  }
  function worklist(){
    const s=state(),{mine,due,count,numbers,conflicts,overdue}=workItems();
    if(view==='mine')return '<section class="panel">'+heading('My tasks · '+mine.length)+taskRows(mine)+'</section>';
    if(view==='alerts')return '<section class="panel">'+heading('Notifications · '+count)+uploadReminder()+taskRows(due.tasks)+
      grid(['Document','Expiry','Level'],due.expiries.map(d=>[esc(d.label),esc(d.expiry),esc(d.alert)]))+
      due.flights.map(f=>button('Flight · '+person(f.personId)?.name+' · '+f.date,'round-day',f.date)).join('')+
      overdue.map(d=>button('Follow-up · '+d.subject,'mail-reminder',d.id)).join('')+
      conflicts.map(r=>button('ตรวจเลขรอบ · '+r.date,'round-day',r.date)).join('')+'</section>';
    const results=[];
    const add=(type,label,action,id)=>{if(applies(label,''))results.push([esc(type),button(label,action,id)]);};
    for(const p of s.people)add('Personnel',[p.name,p.company,p.position].join(' · '),'edit-person',p.id);
    for(const r of s.rotations)add('Rotation',[r.date,numbers.has(r.id)?ordinal(numbers.get(r.id).number):'',r.phase].join(' · '),'round-day',r.date);
    for(const b of s.bookings)add(b.type,[b.date,b.vendor,b.number,b.reference,b.details?.travelCue,b.details?.pnr,...(b.travellers||[]).flatMap(t=>[t.travelCue,t.pnr])].filter(Boolean).join(' · '),'edit-booking',b.id);
    if(canFinance())for(const line of s.financial)add('Invoice',line.vendor+' · '+line.reference,'edit-financial',line.id);
    return '<section class="panel">'+heading('Search FVSB')+filter('Crew, date, booking, Travel Cue, hotel, invoice')+grid(['Type','Result · '+results.length],results)+'</section>';
  }
  function rotationTools(r,data){
    const seq=plannerNumbers(state()).get(r.id);
    const planning=editable()&&phases.indexOf(r.phase)<4;
    const flights=r.flights||[];
    const unassigned=data.rows.filter(x=>!x.m.flightId);
    const actions=(r.phase==='Closed'&&owner()?button('เปิดรอบใหม่','reopen',r.id):'')+
      (r.phase==='Reconciliation'&&editable()?button(r.review?'ส่งตรวจอีกครั้ง':'ส่งตรวจยอด','review',r.id):'');
    return `<details class="panel fv-flights"><summary>Helicopter · ${seq?ordinal(seq.number):'—'} ${seq?.conflict?' · ตรวจเลขรอบที่ล็อกไว้':''} · ${flights.length} เที่ยว · Unassigned ${unassigned.length} ${r.partial?' · Partially executed':''}</summary>
      ${planning?button('เพิ่มเที่ยวบิน','heli','',true):''}
      ${grid(['Flight','Check-in','Departure','Arrival','HO / HI',''],flights.map(f=>{
        const list=data.rows.filter(x=>x.m.flightId===f.id),ho=list.filter(x=>x.m.direction===state().policy.hoDirection).length;
        return [planning&&!f.executed?'<span class="fv-drop" data-flight="'+esc(f.id)+'">'+esc(f.code)+'</span>':esc(f.code),esc(f.checkIn),esc(f.departure),esc(f.arrival),ho+' / '+(list.length-ho),f.executed?chip('Executed','ready'):planning?button('จัดคน','heli',f.id)+button('Execute','fly',f.id):''];
      }))}
      ${grid(['Personnel','Flight','Status',''],data.rows.map(({m,person:p,ready})=>[planning&&!m.executed?'<span draggable="true" data-passenger="'+esc(m.id)+'">⠿ '+esc(p.name)+'</span>':esc(p.name),esc(flights.find(f=>f.id===m.flightId)?.code||'Unassigned'),esc(m.executed?'Executed':m.outcome&&m.outcome!=='Scheduled'?m.outcome:ready?'Ready':'Pending'),planning&&!m.executed?button('เปลี่ยนสถานะ','outcome',m.id):'']))}
    </details><div class="fv-actions">${actions}${r.review?chip('ส่งตรวจโดย '+r.review.by,'ready'):''}</div>`;
  }
  function uploadReminder(){
    if(!plannerUploadDue(state().revisions,today))return '';
    const day=new Date(today).getUTCDay()===1?'จันทร์':'พฤหัสบดี';
    return '<div class="fv-upload-due" role="status"><div><strong>ถึงเวลาอัปโหลด Excel ฉบับใหม่</strong><small>Monthly Crew Planner · วัน'+day+'ที่ '+esc(ticketDate(today))+'</small></div>'+
      (editable()?'':'<small>รอผู้รับผิดชอบอัปโหลดไฟล์</small>')+'</div>';
  }
  function refreshPlannerDay(){
    const on=thaiDay.format(new Date());
    if(on!==today){
      if(month===today.slice(0,7))month=on.slice(0,7);
      today=on;resetCalendar=true;
      if(record&&['planner','alerts'].includes(view)){renderBody();return;}
    }
    const table=body.querySelector('.fv-planner-month');
    if(!table)return;
    for(const cell of table.querySelectorAll('[data-planner-day]')){
      const current=cell.dataset.plannerDay===on;
      cell.classList.toggle('fv-today',current);
      if(cell.tagName==='TH'){
        if(current)cell.setAttribute('aria-current','date');
        else cell.removeAttribute('aria-current');
      }
    }
  }
  function scheduleMidnight(){
    const day=86400000;
    setTimeout(()=>{
      if(!root.isConnected)return;
      refreshPlannerDay();
      scheduleMidnight();
    },day-(Date.now()+7*3600000)%day+100);
  }
  scheduleMidnight();
  document.addEventListener('visibilitychange',()=>{if(document.hidden)lookups.clear();else refreshPlannerDay();});
  const plannerStates={
    pending:['รอจัด / กำลังดำเนินการ','<circle cx="8" cy="8" r="6.3"/><path d="M8 4v4l2.8 1.6"/>'],
    ready:['พร้อมเดินทาง','<path d="m2.4 8.2 3.7 3.7L13.6 4"/>'],
    done:['เดินทางแล้ว','<path d="m1 8 3.2 3.5L10 5m-3 5 1.6 1.6L15 5"/>']
  };
  const plannerIcon=status=>`<svg class="fv-gate-icon" data-state="${status}" aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" stroke="currentColor" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${plannerStates[status][1]}</svg>`;
  let showPlannerInvoices=true;
  const billLabels={none:'ไม่มีการจอง',missing:'รอเอกสาร',pending:'รอกระทบยอด',matched:'กระทบยอดแล้ว'};
  const billPaths={
    Flight:'M21 3c-1-1-3 0-4 1l-5 5-9-2-1 2 7 4-4 5-3-1 3 4 1 1 1-4 5-3 4 7 2-1-2-9 5-5q2-3 0-4Z',
    Hotel:'M3 19V5m18 14v-8a2 2 0 0 0-2-2h-7v7M3 16h18M3 9h5a2 2 0 0 1 2 2v5',
    Transportation:'M3 18v-6l3-7h12l3 7v6H3m1-7h16M7 15h1m8 0h1M5 18v2m14-2v2'
  };
  function billIcon(type,status){
    return '<span class="fv-bill-icon" data-bill="'+status+'"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+billPaths[type]+'"/></svg></span>';
  }
  function billStrip(cell,label){
    if(!cell?.bills)return '';
    const title=label+' · Invoice · '+cell.bills.map(b=>b.type+' '+billLabels[b.status]).join(' / ');
    return '<button type="button" class="fv-bills" data-fv="planner-bills" data-id="'+esc(cell.id)+'" aria-label="'+esc(title)+'">'+cell.bills.map(b=>billIcon(b.type,b.status)).join('')+'</button>';
  }
  function showPlannerBills(id){
    if(!canFinance())return;
    const m=movement(id);
    if(!m?.active)return;
    const r=state().rotations.find(x=>x.id===m.rotationId);
    const canWrite=(editable()||financeEditor())&&r.phase!=='Closed';
    const groups=plannerInvoices(state())(m);
    const content=groups.map(({type,items,status})=>{
      const lines=items.map(({booking:b,line,status:key})=>{
        const description=type==='Flight'?invoiceFlight(b):serviceInfo(b);
        const edit=canWrite?button(line?'แก้ไข':'เพิ่ม Invoice',type==='Flight'?'cue':'stay-bill',b.id):'';
        return '<div class="fv-bill-line"><div><small>'+esc(description)+'</small><div>'+esc(line?.reference||'—')+
          (line?' · '+esc(line.currency)+' '+invoiceNumber(line.amount):'')+' · '+billLabels[key]+'</div></div>'+edit+'</div>';
      }).join('');
      return '<section class="fv-bill-section"><div class="fv-actions">'+billIcon(type,status)+'<strong>'+type+'</strong> · '+billLabels[status]+'</div>'+lines+'</section>';
    }).join('');
    mailDialog('Invoice · '+person(m.personId).name,'<b>'+esc(r.date)+' · '+(m.direction===state().policy.hoDirection?'HO':'HI')+'</b>'+content);
  }
  function plannerEdge(grid){
    return Math.max(...Array.from(grid.querySelectorAll('thead th:not([data-planner-day])'),th=>th.getBoundingClientRect().right));
  }
  root.addEventListener('click',event=>{
    const menu=body.querySelector('.fv-planner-menu[open]');
    if(menu&&!menu.contains(event.target))menu.open=false;
  });
  function firstCalendarDay(grid){
    const edge=plannerEdge(grid);
    return Array.from(grid.querySelectorAll('thead [data-planner-day]')).find(th=>th.getBoundingClientRect().right>edge+2)?.dataset.plannerDay;
  }
  function resizePlanner(){
    const grid=find('.fv-planner .fv-month-scroll');
    if(!grid||!grid.clientWidth)return;
    const table=grid.querySelector('table');
    const width=grid.clientWidth;
    if(grid.closest('.fv-planner-month')){
      const dates=table.querySelectorAll('thead [data-planner-day]').length;
      const anchor=grid.dataset.anchor||firstCalendarDay(grid);
      delete grid.dataset.anchor;

      grid.classList.add('fv-inline-month');
      for(const key of ['company','position']){
        const hide=hiddenColumns.has(key);
        grid.classList.toggle('fv-hide-'+key,hide);
        table.style.setProperty('--'+key,hide?'0px':'');
      }
      const styles=getComputedStyle(table);
      const fixed=['number','name','company','position'].reduce((sum,key)=>sum+parseFloat(styles.getPropertyValue('--'+key)),0);
      const preferred=showPlannerInvoices&&canFinance()?112:76;
      const available=grid.clientWidth-fixed;
      const columns=Math.max(1,Math.floor(available/preferred));
      const dayWidth=(columns>1?Math.floor(available/columns):preferred);
      table.style.minWidth=fixed+dates*dayWidth+'px';
      table.style.zoom=1;
      table.style.setProperty('--month-row','18px');
      table.style.setProperty('--crew-font','9px');
      const target=table.querySelector('thead [data-planner-day="'+anchor+'"]');
      if(target){
        const edge=plannerEdge(grid);
        grid.scrollLeft+=target.getBoundingClientRect().left-edge;
      }
      return;
    }
    const zoom=Math.min(1,Math.max(.70,width/(showPlannerInvoices&&canFinance()?1840:1300)));
    table.style.zoom=zoom;
    const rows=table.querySelectorAll('tbody tr').length;
    const space=window.innerHeight-(widePlanner?grid.getBoundingClientRect().top+14:86);
    table.style.setProperty('--row-size',Math.max(18,Math.min(25,Math.floor((space/zoom-43)/Math.max(1,rows))))+'px');
  }
  const plannerObserver=new ResizeObserver(resizePlanner);
  window.addEventListener('resize',function updatePlannerSize(){if(!root.isConnected)window.removeEventListener('resize',updatePlannerSize);else if(view==='planner')resizePlanner();});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&widePlanner&&view==='planner'&&!dialog.open&&root.isConnected){
      widePlanner=false;renderBody();
    }
  });
  function planner() {
    const workbook=state().schedule;
    if (!workbook) return '<section class="panel" data-planner-drop>'+heading('Monthly crew planner')+uploadReminder()+'<p>Import the <b>MEDCO &amp; FVSB</b> sheet to create rotations and link movements.</p></section>';
    const {range,people,changes,missing,rolling}=state().window||plannerWindow(workbook,month,today,true,true);
    const days=new Set(range);
    const archived=state().archived?workbook:workbook.archivedMonths?.[month];
    const schedule=archived||workbook;
    const bills=canFinance()&&showPlannerInvoices?(state().summary?m=>state().summary[m.id]?.bills:plannerInvoices(state())):null;
    const cells=new Map();
    const calendar=state().summary?null:calendarRows(state());
    const manualById=new Map();
    for(const m of state().movements.filter(m=>m.active&&m.source==='manual')){
      const on=state().rotations.find(r=>r.id===m.rotationId)?.date;
      if(!days.has(on))continue;
      const p=person(m.personId);
      if(!manualById.has(p.id))manualById.set(p.id,{...p,personId:p.id,entries:{}});
      manualById.get(p.id).entries[on]=m.direction===state().policy.hoDirection?'HO':'HI';
    }
    for(const r of state().rotations.filter(r=>days.has(r.date))){
      const rows=state().summary?state().movements.filter(m=>m.rotationId===r.id).map(m=>({m,ready:state().summary[m.id]?.ready})):calendar(r);
      for(const {m,ready} of rows)
        cells.set(r.date+m.personId+m.direction,{id:m.id,bills:bills?.(m),ready,executed:m.executed||['Executed','Reconciliation','Closed'].includes(r.phase)});
    }
    const slots=[];
    const visibleRows=people.map(row=>{
      const extra=manualById.get(row.personId);
      manualById.delete(row.personId);
      return {...row,entries:{...row.entries,...extra?.entries}};
    });
    visibleRows.push(...manualById.values());
    // Show withdrawn cells without reactivating the original movement.
    for(const id of Object.keys(changes)){
      const p=person(id);
      if(p&&!visibleRows.some(row=>row.personId===id))
        visibleRows.push({...p,personId:id,entries:{},removed:true});
    }
    visibleRows.filter(p=>applies(p.name+' '+p.company+' '+p.position,'')).forEach((row,index)=>{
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
          <th scope="row" class="fv-name">${esc(row.name)}${row.removed?chip('ถอนจากไฟล์','wait'):''}<small class="fv-compact-meta">${esc(row.company)} · ${esc(row.position)}</small></th>
          ${index===0?`<td class="fv-company" rowspan="${slot.people.length}">${esc(slot.company)}</td><td class="fv-position" rowspan="${slot.people.length}">${esc(slot.position)}</td>`:''}
          ${range.map(on=>{
            const code=row.entries[on];
            const cell=cells.get(on+row.personId+(code==='HO'?state().policy.hoDirection:state().policy.hiDirection));
            const gate=cell?.executed?'done':cell?.ready?'ready':'pending';
            const label=cell?row.name+' · '+code+' · '+showDate(on)+' · '+plannerStates[gate][0]:'';
            const withdrawn=(code==='HO'||code==='HI')&&!cell;
            const delta=changes[row.personId];
            const changed=delta&&Object.hasOwn(delta,on);
            const note=changed?'Excel · '+(delta[on]??'ว่าง')+' → '+(people.find(p=>p.personId===row.personId)?.entries[on]??'ว่าง'):'';
            const star=changed?'<span class="fv-change-star" role="img" aria-label="'+esc(note)+'">*</span>':'';
            return `<td data-planner-day="${on}"${changed?' class="fv-changed"':withdrawn?' aria-label="Withdrawn"':''}>${star}${withdrawn?'—':code==='HO'||code==='HI'?`<span class="fv-movement-stack"><button type="button" class="fv-code ${code.toLowerCase()}" data-fv="round-day" data-id="${on}" data-mid="${esc(cell?.id)}" data-gate="${gate}" aria-label="${esc(label)}">${code}</button><span class="fv-movement-icons">${plannerIcon(gate)}${billStrip(cell,label)}</span></span>`:esc(code??'–')}</td>`;
          }).join('')}</tr>`).join('')}</tbody>`;
    }).join('');
    const period=showDate(range[0])+(range[0].slice(0,4)!==range.at(-1).slice(0,4)?' '+range[0].slice(0,4):'')+' – '+showDate(range.at(-1))+' '+range.at(-1).slice(0,4);
    return `<section class="panel fv-planner ${rolling?'fv-planner-compact':'fv-planner-month'} ${widePlanner?'fv-planner-wide':''} ${bills?'fv-with-bills':''}">
      <div class="fv-bar"><div class="fv-planner-title"><div><details class="fv-planner-menu"><summary aria-label="Monthly crew planner · เปิดเมนู FPSO Ventures"><h2>Monthly crew planner</h2></summary></details><small>${period} · ${range.length} วัน · ${slots.reduce((n,slot)=>n+slot.people.length,0)} คน</small></div>
      ${editable()?`<button type="button" class="fv-planner-import" data-fv="planner-upload" title="คลิกเลือกไฟล์ หรือลากไฟล์ .xlsx มาวางตรงไหนก็ได้ในตาราง">
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/></svg>
        อัปโหลด Excel · ลากวางได้</button>${button('ตรวจ HO ซ้ำ','review-ho')}`:''}</div>
      <div class="fv-actions">${columnToggle('company','Company')}${columnToggle('position','Position')}${filter('Find name or position')}${chooseMonth()}${button('วันนี้','planner-range')}<button type="button" data-fv="planner-back" aria-label="ย้อน 7 วัน">‹</button><button type="button" data-fv="planner-forward" aria-label="ถัดไป 7 วัน">›</button>${button(widePlanner?'ย่อหน้าจอ':'เต็มจอ','planner-wide')}</div></div>${uploadReminder()}
      ${canFinance()?`<div class="fv-invoice-key"><label><input type="checkbox" name="plannerInvoices" ${bills?'checked':''}> Invoice</label>
      ${bills?'<span>เที่ยวบิน · โรงแรม · รถรับส่ง</span>'+Object.entries(billLabels).map(([key,name])=>'<span data-bill="'+key+'">'+name+'</span>').join(''):''}</div>`:''}
      <div class="fv-planner-key">
      <p class="fv-sub fv-gate-key">${Object.keys(plannerStates).map(key=>`<span>${plannerIcon(key)}${plannerStates[key][0]}</span>`).join('')} <span class="fv-change-key">*</span> เปลี่ยนจาก Excel ครั้งก่อน · <span class="fv-today-key">วันนี้</span></p>
      <p class="fv-sub">Revision ${esc(schedule.revision)} · ${esc(schedule.source)}${archived?' · Previous workbook':''}</p></div>
      ${missing.length&&people.length?'<small>ยังไม่มีข้อมูล Excel เดือน '+esc(missing.join(', '))+'</small>':''}
      ${missing.length&&!people.length&&!visibleRows.some(row=>Object.keys(row.entries).some(on=>days.has(on)))?'<p class="fv-empty" data-planner-drop>ไม่มีข้อมูลในช่วงวันที่เลือก กรุณาเลือกเดือนที่มีข้อมูลหรืออัปโหลด Excel</p>':
        `<div class="fv-scroll fv-month-scroll" data-planner-drop data-start="${range[0]}" tabindex="0" role="region" aria-label="Scrollable month">
          <table style="--days:${range.length}" aria-label="Monthly crew planner from Excel">
          <thead><tr><th class="fv-number">No.</th><th class="fv-name">Name</th><th class="fv-company">Company</th><th class="fv-position">Position</th>
            ${range.map(on=>{
              const day=new Date(on).getUTCDay(),r=rotationDay(on);
              const hasCode=people.some(row=>['HO','HI'].includes(row.entries[on]));
              const active=r?state().movements.filter(m=>m.rotationId===r.id && m.active):[];
              const inbound=active.filter(m=>m.direction==='Inbound').length;
              const label=weekdayName.format(new Date(on))+' '+showDate(on)+(r?` · ${inbound} Inbound / ${active.length-inbound} Outbound`:'');
              return `<th data-planner-day="${on}" class="${state().policy.receiveDays.includes(day)?'fv-review ':''}${hasCode||active.length?'fv-travel':''}">
                <button type="button" data-fv="round-day" data-id="${on}" aria-label="${esc(label)}"><small>${weekdayName.format(new Date(on))}</small><b>${Number(on.slice(-2))}</b><small>${shortDate.format(new Date(on)).split(' ').at(-1)}</small></button></th>`;
            }).join('')}</tr></thead>${rows}</table></div>`}
      </section>`;
  }
  const timeline={rotation:'',step:null,filter:'pending',page:0,person:'',service:''};
  const mailIcon=`<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m3 6 9 7 9-7"/></svg>`;
  function mailLink(step,label,mid='',template='',full=false) {
    if (!editable()) return '';
    const title='Compose email · '+label;
    return `<button type="button" class="${full?'primary':'fv-envelope'}" data-fv="compose-step" data-id="${step}" data-mid="${esc(mid)}" data-template="${esc(template)}" aria-label="${esc(title)}" title="${esc(title)}">${mailIcon}${full?' Compose Email':''}</button>`;
  }
  function lastDraft(r,step) {
    return (state().emailDrafts || []).filter(d=>d.rotationId===r.id && d.step===step &&
      (!d.movementId || movement(d.movementId)?.active)).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))[0];
  }
  function serviceTemplate(type) {
    return ({Flight:'flight-request',Hotel:'hotel',Medical:'medical',Transportation:'transportation'})[type] || 'followup';
  }
  function personnelPanel(data) {
    const {rows,shared}=data;
    const ready=rows.filter(row=>row.ready).length;
    const filters=[['pending','ต้องติดตาม',rows.length-ready],['all','ทั้งหมด',rows.length],
      ...['HO','HI'].map(code=>[code,code,rows.filter(row=>row.code===code).length])];
    const controls=filters.map(([id,label,n])=>`<button type="button" data-fv="crew-filter" data-id="${id}" aria-pressed="${timeline.filter===id}">${label} ${n}</button>`).join('');
    const visible=rows.filter(row=>timeline.filter==='all' || (timeline.filter==='pending'?!row.ready:row.code===timeline.filter));
    return `<section class="panel fv-crew-status"><div class="fv-bar"><div class="fv-actions"><h2>สถานะรายบุคคล</h2>
      ${chip('พร้อม '+ready+' / '+rows.length+' คน','ready')}</div><div class="fv-switches">${controls}</div></div>
      ${shared.length?`<button type="button" class="fv-shared" data-fv="stage" data-id="5">งานบังคับระดับรอบยังค้าง ${shared.length} รายการ · ตรวจความพร้อม ›</button>`:''}
      ${grid(['ลูกเรือ','ทิศทาง','เที่ยวบิน','โรงแรม','รถรับส่ง','ความพร้อม',editable()?'อีเมล':''],visible.map(({m,person:p,services,remaining,code,ready})=>{
        const initials=p?.name?.trim().split(/\s+/).slice(0,2).map(w=>w[0]).join('')||'–';
        const pending=services.find(s=>s.waiting);
      const mail=pending?serviceTemplate(pending.type):!ready?'followup':
          services[0].records.length?(m.direction==='Outbound'?'outbound-travel':'inbound-ticket'):'followup';
        const focus=(content,type='')=>`<button type="button" class="fv-focus" data-fv="crew-focus" data-id="${esc(m.id)}" data-service="${type}">${content}</button>`;
        return [focus(`<span class="fv-avatar">${esc(initials)}</span><span><strong>${esc(p?.name)}</strong><small>${esc(p?.position)}</small></span>`),
          `<b class="fv-dir ${code}">${code}</b> ${m.direction==='Inbound'?'ขาขึ้น':'ขาลง'}`,
          ...services.map(s=>s.label==='—'?'—':focus(s.label==='ยืนยันแล้ว'?`<span class="fv-clear">✓ ยืนยันแล้ว</span>`:chip(s.label,'wait'),s.type)),
          focus(ready?chip('พร้อม','ready'):chip('ค้าง '+remaining.length+' งาน','wait')),mailLink(4,p?.name,m.id,mail)];
      }),rows.length?'ไม่มีรายชื่อที่ต้องติดตาม':'ยังไม่มีลูกเรือในรอบนี้')}</section>`;
  }
  const flowIcons=[
    'M21 3c-2-1-4 1-5 2l-4 4-8-2-2 2 7 4-3 4-3-1-1 1 5 5 1-1-1-3 4-3 4 7 2-2-2-8 4-4c1-1 3-3 2-5Z',
    'M4 21V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v16M2 21h20M17 10h4v11M8 7h1m3 0h1m-5 4h1m3 0h1M9 21v-6h4v6',
    'M4 14C-2 7 6 0 12 6c6-6 14 1 8 8l-8 7-5-5M2 12h6l2-3 3 7 2-4h7',
    'M2 9l10-5 10 5-10 5L2 9Zm4 2v6q6 5 12 0v-6m4-2v7',
    'M12 22H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8l6 6v5M14 2v6h6m-6 10 3 3 5-6',
    'M3 6h18v15H3zM3 10h18M7 3v5m10-5v5M7 14h1m4 0h1m4 0h1m-11 4h1m4 0h1'
  ];
  const flowIcon=i=>'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+flowIcons[i]+'"/></svg>';

  // Display-only stage. Keep the original manifest step in stored drafts and history.
  const notifyCrew=9;
  const compactStages=[0,4,notifyCrew,2];
  const compactStep=n=>n===notifyCrew?notifyCrew:n===0?0:n===2||n===6?2:4;
  const mailStage=d=>isCrewManifest(d.template)?notifyCrew:compactStep(d.step);
  const ticketDate=date=>date?showDate(date)+' '+date.slice(0,4):'—';
  const stayDate=(date,time)=>[ticketDate(date),time].filter(Boolean).join(' · ');
  const placePickers=new WeakMap();
  function mountStayPlaces(f,type){
    placePickers.get(f)?.abort();
    if(!['Hotel','Transportation'].includes(type))return;
    const lifecycle=new AbortController();
    placePickers.set(f,lifecycle);
    const listen=(target,event,handler)=>target.addEventListener(event,handler,{signal:lifecycle.signal});
    const rooms=state().bookings.filter(b=>b.type==='Hotel'&&b.status!=='Cancelled'&&b.vendor);
    const mid=f.elements.namedItem('movementId')?.value||timeline.person;
    const hotels=[...rooms.filter(b=>b.movementId===mid).map(b=>b.vendor),
      ...Object.values(hotelLabels).map(v=>v.split(' · ')[1]),...rooms.map(b=>b.vendor)];
    const places=type==='Hotel'?hotels:['U-Tapao','BKK','DMK',hospital,...hotels];
    for(const key of type==='Hotel'?['vendor']:['pickup','destination']){
      const input=f.elements.namedItem(key);
      if(!input||input.disabled||input.dataset.placePicker)continue;
      input.dataset.placePicker='true';
      input.placeholder=type==='Hotel'?'ค้นหาโรงแรม':'เลือกหรือค้นหา';
      const box=document.createElement('div');
      box.className='fv-place-options';
      box.id='fv-place-'+(f.dataset.stay?'inline-':'edit-')+key;
      box.setAttribute('role','listbox');
      box.hidden=true;
      input.closest('label').after(box);
      input.setAttribute('role','combobox');
      input.setAttribute('aria-autocomplete','list');
      input.setAttribute('aria-controls',box.id);
      input.setAttribute('aria-expanded','false');
      let timer,controller,active=-1;
      const close=()=>{
        clearTimeout(timer);controller?.abort();
        if(box.hidePopover&&box.matches(':popover-open'))box.hidePopover();
        box.hidden=true;
        input.setAttribute('aria-expanded','false');
        input.removeAttribute('aria-activedescendant');
        active=-1;
      };
      const choose=name=>{
        input.value=name;
        input.dispatchEvent(new Event('input',{bubbles:true}));
        input.dispatchEvent(new Event('change',{bubbles:true}));
        close();
      };
      const draw=(q,extra=[],hint='')=>{
        if(!input.isConnected||document.activeElement!==input)return;
        const seen=new Set();
        const options=[];
        for(const name of [...placeSuggestions(places,q),...extra]){
          const id=name.trim().toLowerCase();
          if(!id||seen.has(id))continue;
          seen.add(id);options.push(name.trim());
        }
        const previous=box.children[active]?.textContent;
        active=previous?options.indexOf(previous):-1;
        input.removeAttribute('aria-activedescendant');
        box.replaceChildren();
        for(const name of options){
          const option=document.createElement('div');
          option.setAttribute('role','option');
          option.id=box.id+'-'+box.childElementCount;
          option.textContent=name;
          if(active===box.childElementCount){
            option.setAttribute('aria-selected','true');
            input.setAttribute('aria-activedescendant',option.id);
          }
          const start=q?name.toLowerCase().indexOf(q):-1;
          if(start>=0){
            const match=document.createElement('b');
            match.textContent=name.slice(start,start+q.length);
            option.replaceChildren(name.slice(0,start),match,name.slice(start+q.length));
          }
          option.onmousedown=e=>e.preventDefault();
          option.onclick=()=>choose(name);
          box.append(option);
        }
        if(hint||!options.length){
          const msg=document.createElement('small');
          msg.textContent=hint||'ไม่พบชื่อ · พิมพ์เองได้';
          box.append(msg);
        }
        box.hidden=false;
        if(box.showPopover&&!box.matches(':popover-open')){box.popover='manual';box.showPopover();}
        const rect=input.getBoundingClientRect(),above=innerHeight-rect.bottom<190&&rect.top>innerHeight-rect.bottom;
        const width=Math.min(innerWidth-24,Math.max(260,rect.width));
        Object.assign(box.style,{width:width+'px',left:Math.max(12,Math.min(rect.left,innerWidth-width-12))+'px',
          top:above?'auto':rect.bottom+4+'px',bottom:above?innerHeight-rect.top+4+'px':'auto',
          maxHeight:Math.min(245,Math.max(85,(above?rect.top:innerHeight-rect.bottom)-16))+'px'});
        input.setAttribute('aria-expanded','true');
      };
      const search=()=>{
        clearTimeout(timer);controller?.abort();
        active=-1;
        const q=input.value.trim().toLowerCase();
        if(q.length<3||q.length>100||places.some(p=>p.toLowerCase()===q)||/@|\d{6}/.test(q))return draw(q);
        draw(q,[],'กำลังค้นหาโรงแรม…');
        controller=new AbortController();
        const {signal}=controller;
        timer=setTimeout(async()=>{
          try{
            if(!input.isConnected)return;
            const response=await fetch('/api/hotel-search?q='+encodeURIComponent(q),{signal});
            if(!response.ok)throw Error();
            const data=await response.json();
            if(!signal.aborted)draw(q,data.hotels.map(h=>h.name));
          }catch{if(!signal.aborted)draw(q,[],'ค้นหาออนไลน์ไม่ได้ · พิมพ์ชื่อเองได้');}
        },450);
      };
      lifecycle.signal.addEventListener('abort',()=>{
        close();box.remove();delete input.dataset.placePicker;
        for(const attr of ['role','aria-autocomplete','aria-controls','aria-expanded','placeholder'])input.removeAttribute(attr);
      },{once:true});
      listen(input,'focus',()=>{input.select();draw('');});
      listen(input,'click',()=>{if(box.hidden)draw('');});
      listen(input,'input',search);
      listen(input,'blur',close);
      listen(input,'keydown',e=>{
        if(e.isComposing)return;
        if(e.key==='Escape'&&!box.hidden){e.preventDefault();e.stopPropagation();close();return;}
        if(box.hidden&&e.key==='ArrowDown')draw('');
        if(box.hidden)return;
        const items=box.querySelectorAll('[role=option]');
        if(e.key==='Enter'&&active<0&&items.length&&input.value.trim()){
          e.preventDefault();choose(items[0].textContent);return;
        }
        if(e.key==='Enter'&&active>=0){e.preventDefault();choose(items[active].textContent);return;}
        if(!items.length||!['ArrowDown','ArrowUp'].includes(e.key))return;
        e.preventDefault();
        active=e.key==='ArrowDown'?(active+1)%items.length:active<=0?items.length-1:active-1;
        items.forEach((item,i)=>item.setAttribute('aria-selected',String(i===active)));
        input.setAttribute('aria-activedescendant',items[active].id);
        items[active].scrollIntoView({block:'nearest'});
      });
    }
  }
  function mountStayDates(f,type){
    const pairs=type==='Hotel'?[['checkIn','inTime','Check-in'],['checkOut','outTime','Check-out']]:
      type==='Transportation'?[['date','time','Date']]:[];
    for(const [dateName,timeName,title] of pairs){
      const date=f.elements[dateName],time=f.elements[timeName];
      const label=date.closest('label');
      time.closest('label').hidden=true;
      label.hidden=true;
      const slot=document.createElement('div');
      slot.className='stay-date';
      slot.innerHTML='<span>'+title+'</span><button type="button" aria-haspopup="dialog"></button>';
      const trigger=slot.querySelector('button');
      const refresh=()=>{
        trigger.textContent=date.value?stayDate(date.value,time.value):'เลือกวันที่และเวลา';
        trigger.setAttribute('aria-label',title+' '+trigger.textContent);
      };
      refresh();
      label.after(slot);
      trigger.onclick=()=>pickStayDate(title,date,time,refresh);
    }
  }
  function pickStayDate(title,date,time,refresh){
    const picker=document.createElement('dialog');
    picker.className='stay-calendar';
    picker.setAttribute('aria-label',title);
    let selected=date.value||today,month=selected.slice(0,7)+'-01';
    const [hour='',minute='']=time.value.split(':');
    const numbers=n=>['',...Array.from({length:n},(_,i)=>String(i).padStart(2,'0'))];
    const clockSelect=(n,name,v)=>'<select aria-label="'+name+'">'+numbers(n).map(x=>'<option value="'+x+'" '+(x===v?'selected':'')+'>'+(x||'– –')+'</option>').join('')+'</select>';
    picker.innerHTML='<div class="fv-bar"><strong>'+title+'</strong><button type="button" aria-label="ปิด">×</button></div>'+
      '<div class="cal-month"><button type="button" aria-label="เดือนก่อน">‹</button><strong aria-live="polite"></strong><button type="button" aria-label="เดือนถัดไป">›</button></div>'+
      '<div class="cal-days"></div><div class="cal-clock"><b>เวลา · 24 ชม.</b>'+clockSelect(24,'ชั่วโมง',hour)+' : '+clockSelect(60,'นาที',minute)+'</div>'+
      '<div class="cal-foot"><span></span><button type="button" class="primary">ตกลง</button></div>';
    const days=picker.querySelector('.cal-days'),[hh,mm]=picker.querySelectorAll('select');
    const ok=picker.querySelector('.primary');
    const update=()=>{
      ok.disabled=!hh.value||!mm.value;
      picker.querySelector('.cal-foot span').textContent=stayDate(selected,ok.disabled?'':hh.value+':'+mm.value);
    };
    const renderCalendar=()=>{
      const first=new Date(month);
      picker.querySelector('.cal-month strong').textContent=first.toLocaleDateString('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
      days.innerHTML=['จ','อ','พ','พฤ','ศ','ส','อา'].map(x=>'<span>'+x+'</span>').join('')+
        '<i></i>'.repeat((first.getUTCDay()+6)%7);
      for(let d=month;d.slice(0,7)===month.slice(0,7);d=plus(d,1)){
        const day=document.createElement('button');
        day.type='button';day.textContent=Number(d.slice(-2));day.dataset.day=d;
        day.setAttribute('aria-label',ticketDate(d));
        day.setAttribute('aria-pressed',String(d===selected));
        days.append(day);
      }
      update();
    };
    days.onclick=e=>{
      if(!e.target.dataset.day)return;
      selected=e.target.dataset.day;
      days.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.day===selected)));
      update();
    };
    picker.querySelectorAll('.cal-month button').forEach((b,i)=>b.onclick=()=>{
      const next=plus(month,i?32:-1).slice(0,7)+'-01';
      if(/^20/.test(next)){month=next;renderCalendar();}
    });
    picker.querySelector('button').onclick=()=>picker.close();
    hh.onchange=mm.onchange=update;
    ok.onclick=()=>{
      if(ok.disabled)return;
      date.value=selected;time.value=hh.value+':'+mm.value;
      for(const el of [date,time]){el.dataset.edited='true';el.dispatchEvent(new Event('input',{bubbles:true}));}
      refresh();picker.close();
    };
    picker.onclose=()=>picker.remove();
    root.append(picker);
    renderCalendar();picker.showModal();
  }
  const pickerOpen=new Set(),pickerText=new Map(),hoSearchDays=new Map();
  const flightCache=new Map(),checkedRoutes=new Set(),flightNotes=new Map(),manualOptions=new Set();
  let flightQuota;
  function mountFlightPicker(el,m,leg,travelDate){
    const panel=el.nextElementSibling;
    if(!panel?.matches('[data-picker]'))return;
    const locked=!editable()||m.executed||['Executed','Reconciliation','Closed'].includes(rotation().phase);
    const options=(m.flightOptions||[]).map(o=>({...o}));
    const add=(o,selected=false)=>{
      const existing=options.find(v=>v.date===o.date&&v.line===o.line);
      if(existing){if(selected)existing.selected=true;}
      else options.push({...o,selected});
    };
    const code=m.direction===state().policy.hoDirection?'HO':'HI';
    const from=leg.origin?.replace('/',','),to=leg.destination?.replace('/',',');
    const route=from+':'+to+':';
    const canSearch=!locked&&from&&to&&record.grant.personal;
    const cached=d=>{
      const result=flightCache.get(route+d);
      return result?.at>Date.now()-21600000?result:null;
    };
    const optionKey=o=>m.id+o.date+o.line;
    const quotaLabel=()=>flightQuota?'โควตาคงเหลือประมาณ '+flightQuota.left+' / '+flightQuota.limit+' ครั้ง':'โควตาฟรี';
    const lookup=async(date)=>{
      const priorQuota=flightQuota;
      const op=date?'search':'status';
      const result=await api('fvsb.flights',{},{action:'fvsb.flights',op,from,to,date,id:m.id});
      if(date||priorQuota===flightQuota)flightQuota=result.quota;
      if(!result.connected)throw Error('ยังไม่ได้เชื่อมต่อระบบค้นหา');
      if(result.limited)throw Error('โควตาฟรีเต็มแล้ว · เพิ่มเที่ยวบินเองได้');
      if(date)flightCache.set(route+date,result);
      else for(const [key,value] of Object.entries(result.results||{}))flightCache.set(key,value);
      return result;
    };
    const suggested=[-3,-2,-1].map(n=>plus(rotation().date,n));
    const {days,matches}=flightWindow(rotation().date,code,leg,hoSearchDays.get(m.id)||[]);
    const defaultDay=code==='HO'?(days.at(-1)||m.exceptions?.travelDate||suggested.at(-1)):travelDate;
    const dates=[...new Set([...suggested,...days,...(m.exceptions?.travelDate?[m.exceptions.travelDate]:[])])].sort();
    const visible=o=>days.includes(o.date)||o.selected;
    const bookings=new Map(state().bookings.filter(b=>b.type==='Flight'&&b.status!=='Cancelled'&&
      (b.rotationId===m.rotationId||days.includes(b.date))).map(b=>[b.id,b]));
    for(const rid of new Set([...bookings.values()].map(b=>b.rotationId))){
      for(const row of quoteChoices(state(),rid,m.id,true)){
        const booking=bookings.get(row.bookingId);
        if(!booking)continue;
        for(const o of flightOptionsFromText(row.option,booking.date))if(matches(o))add(o);
      }
    }
    for(const peer of state().movements){
      if(peer.id!==m.id&&peer.active&&!peer.flightMode)
        for(const o of peer.flightOptions||[])if(matches(o))add(o);
    }
    for(const d of days)for(const f of cached(d)?.flights||[]){
      add({date:d,line:f.line});
    }
    const note=o=>{
      if(!o.selected)return '';
      const result=cached(o.date),key=optionKey(o);
      const verified=result?.flights.some(f=>f.line===o.line);
      const changed=verified&&flightNotes.get(key);
      const label=manualOptions.has(key)?'เพิ่มเอง · ไม่ใช้โควตา':verified?
        '✓ ตรวจสอบแล้ว · ใช้ข้อมูลซ้ำได้ถึง '+new Date(result.at+21600000).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}):
        'ข้อมูลที่บันทึกไว้ · ยังไม่ได้ยืนยันเวลาล่าสุด';
      return '<div class="fp-note">'+esc(label)+(changed?'<strong>'+esc(changed)+'</strong>':'')+'</div>';
    };
    options.sort((a,b)=>a.date.localeCompare(b.date)||a.line.split(' ')[3].localeCompare(b.line.split(' ')[3]));
    const renderOptions=()=>{
      const toolsOpen=panel.querySelector('.fp-more')?.open||pickerText.has(m.id);
      const chosen=options.filter(o=>o.selected);
      panel.innerHTML='<summary>เลือกเที่ยวบิน'+(chosen.length?' · '+chosen.length+' เที่ยวบิน':'')+'</summary>'+
        (code==='HO'?'<div class="fp-days" role="group" aria-label="เลือกวันเดินทาง"><small>เลือกได้หลายวัน · BKK / DMK</small>'+
          dates.map(d=>'<button type="button" data-day-pick="'+esc(d)+'" aria-pressed="'+days.includes(d)+'" aria-label="'+esc(ticketDate(d))+'">'+(days.includes(d)?'✓ ':'')+esc(showDate(d))+'</button>').join('')+
          '<label>+ วันอื่น<input type="date" min="2000-01-01" max="2099-12-31" aria-label="เพิ่มวันเดินทาง" data-day-extra></label></div>':
          '<small>ข้อมูลใน HarborFlow · BKK / DMK · เลือกได้หลายเที่ยวบิน</small>')+
        (canSearch?'<div class="fp-quota" role="status"><b>'+esc(quotaLabel())+'</b><div>ติ๊กครั้งแรกสูงสุด 1 ครั้งต่อเส้นทางและวัน · ใช้ผลเดิมได้ 6 ชม.</div></div>':'')+
        [...new Set([...days,...options.filter(visible).map(o=>o.date)])].sort().map(date=>{
          const rows=options.map((o,i)=>{
          if(o.date!==date||!visible(o))return '';
          const [no,from,to,start,end]=o.line.split(' ');
          const time=v=>v.slice(0,2)+':'+v.slice(2);
          const day=flightOptionText(o).slice(0,10)+(o.date.slice(0,4)!==rotation().date.slice(0,4)?' '+o.date.slice(0,4):'');
          return '<label class="fp-row"><input type="checkbox" data-choose="'+i+'" '+(o.selected?'checked ':'')+(locked?'disabled':'')+'><span>'+esc(day)+'</span><b>'+esc(no)+'</b><span>'+esc(from+' → '+to)+'</span><span>'+esc(time(start)+' – '+time(end))+'</span></label>'+note(o);
          }).join('');
          return (code==='HO'&&!days.includes(date)?'<small>เที่ยวบินที่ติ๊กไว้ · นอกวันที่ค้นหา</small>':'')+(rows||'<small>'+esc(ticketDate(date))+(cached(date)?' · ไม่พบเที่ยวบินตรง':canSearch?'<button type="button" class="secondary" data-first="'+esc(date)+'">ค้นหาครั้งแรก · 1 โควตา</button>':' · ยังไม่มีข้อมูลเที่ยวบิน')+'</small>');
        }).join('')+
        (locked?'':'<details class="fp-more" '+(toolsOpen?'open':'')+'><summary>เพิ่มเที่ยวบินเอง</summary>'+
          '<small>ถ้าไม่ระบุวันที่ จะใช้ '+esc(ticketDate(defaultDay))+' · ตัวอย่าง '+esc(flightOptionText({date:defaultDay,line:code==='HO'?'FD3521 BFV DMK 1540 1630':'FD3520 DMK BFV 1500 1600'}))+'</small>'+
          '<textarea aria-label="รายละเอียดเที่ยวบิน" rows="2" maxlength="2000" placeholder="วางเที่ยวบินจาก Travel Cue เช่น FD3520 DMK BFV 1500 1600 คั่นด้วย // หรือขึ้นบรรทัดใหม่"></textarea>'+
          '<div class="fv-actions"><button type="button" class="secondary" data-fp-add>+ เพิ่มเที่ยวบิน</button>'+
          (m.flightOptions?.some(x=>!x.selected)?'<button type="button" class="secondary" data-fp-clear>ล้างรายการที่ไม่ได้เลือกของคนนี้</button>':'')+
          '</div></details><small role="alert"></small>');
      if(!locked)panel.querySelector('textarea').value=pickerText.get(m.id)||'';
    };
    panel.open=panel.open||pickerOpen.has(m.id);
    const loadStatus=async()=>{
      if(!panel.open||!canSearch||checkedRoutes.has(route))return;
      checkedRoutes.add(route);
      try{
        await lookup();
        if(panel.isConnected&&!panel.inert&&panel.ontoggle===togglePicker&&!panel.querySelector('.fp-more[open]'))mountFlightPicker(el,m,leg,travelDate);
      }catch{checkedRoutes.delete(route);}
    };
    const togglePicker=()=>{
      if(!panel.isConnected)return;
      panel.open?pickerOpen.add(m.id):pickerOpen.delete(m.id);
      loadStatus();
    };
    panel.ontoggle=togglePicker;
    loadStatus();
    renderOptions();
    const toggleDay=d=>{
      if(!d||code!=='HO'||panel.inert)return;
      hoSearchDays.set(m.id,days.includes(d)?days.filter(v=>v!==d):[...days,d]);
      pickerOpen.add(m.id);
      mountFlightPicker(el,m,leg,travelDate);
    };
    const dayControls=panel.querySelector('.fp-days');
    if(dayControls){
      dayControls.onclick=e=>{if(e.target.dataset.dayPick)toggleDay(e.target.dataset.dayPick);};
      dayControls.onchange=e=>{if(e.target.validity.valid&&!days.includes(e.target.value))toggleDay(e.target.value);};
    }
    if(locked)return;
    const save=async(clear=false)=>{
      const rows=options.filter(o=>o.selected||!clear&&m.flightOptions?.some(v=>v.date===o.date&&v.line===o.line));
      if(rows.length>40){panel.querySelector('[role=alert]').textContent='เก็บได้ไม่เกิน 40 เที่ยวบินต่อคน';return false;}
      pickerOpen.add(m.id);
      panel.inert=true;
      const ok=await command('flight-options',{rotationId:m.rotationId,movementId:m.id,options:rows});
      panel.inert=false;
      return ok;
    };
    panel.oninput=e=>{if(e.target.tagName==='TEXTAREA')pickerText.set(m.id,e.target.value);};
    const verifyDate=async d=>{
      if(cached(d))return cached(d);
      panel.inert=true;
      const status=panel.querySelector('[role=status]');
      status.textContent='กำลังตรวจสอบเที่ยวบิน…';
      try{return await lookup(d);}
      catch(error){panel.querySelector('[role=alert]').textContent=error.message+' · เพิ่มเที่ยวบินเองได้';}
      finally{panel.inert=false;status.textContent=quotaLabel();}
    };
    panel.onchange=async e=>{
      const t=e.target;
      if(t.hasAttribute('data-choose')){
        const option=options[Number(t.dataset.choose)];
        if(t.checked&&canSearch&&matches(option)&&!manualOptions.has(optionKey(option))){
          const result=await verifyDate(option.date);
          if(!panel.isConnected||!result){t.checked=false;return;}
          const same=result.flights.filter(f=>f.line.split(' ',3).join(' ')===option.line.split(' ',3).join(' '));
          if(!same.some(f=>f.line===option.line)){
            if(same.length!==1){
              t.checked=false;
              mountFlightPicker(el,m,leg,travelDate);
              panel.querySelector('[role=alert]').textContent='ยืนยันเที่ยวบินนี้ไม่ได้ · ตรวจสอบกับ Travel Cue หรือเพิ่มเที่ยวบินเอง';
              return;
            }
            const times=line=>line.split(' ').slice(3).map(v=>v.slice(0,2)+':'+v.slice(2)).join(' – ');
            const old=option.line;
            option.line=same[0].line;
            flightNotes.set(optionKey(option),'เวลาเปลี่ยนจาก '+times(old)+' เป็น '+times(option.line)+' · จะใช้เวลาใหม่ในอีเมล');
            const duplicate=options.findIndex(v=>v!==option&&v.date===option.date&&v.line===option.line);
            if(duplicate>=0)options.splice(duplicate,1);
          }
        }
        option.selected=t.checked;
        if(!await save()&&panel.isConnected)mountFlightPicker(el,m,leg,travelDate);
      }
    };
    panel.onclick=async e=>{
      if(e.target.dataset.first){
        if(await verifyDate(e.target.dataset.first)&&panel.isConnected)mountFlightPicker(el,m,leg,travelDate);
        return;
      }
      if(e.target.closest('[data-fp-clear]'))return save(true);
      if(!e.target.closest('[data-fp-add]'))return;
      const input=panel.querySelector('textarea');
      const values=flightOptionsFromText(input.value,defaultDay);
      if(!values.length){panel.querySelector('[role=alert]').textContent='ตรวจวันที่และรูปแบบ เช่น FD3520 DMK BFV 1500 1600';return;}
      const before=options.map(v=>({...v}));
      values.forEach(v=>{manualOptions.add(optionKey(v));add(v,true);});
      pickerText.delete(m.id);
      if(!await save()){options.splice(0,options.length,...before);pickerText.set(m.id,input.value);}
    };
  }
  const stayDrafts=new Map(),pendingStays=new Map();
  function stayRow(b,canEdit,pending=false){
    const d=b.details||{},hotel=b.type==='Hotel';
    const headers=hotel?['ชื่อโรงแรม','Check-in','Check-out']:['Date','From','To','Provided by'];
    const cells=hotel?[b.vendor,stayDate(d.checkIn||b.date,d.inTime),stayDate(d.checkOut,d.outTime)]:
      [stayDate(b.date,b.time),d.pickup,d.destination,d.provider];
    const action=pending?'<small role="status">กำลังบันทึก…</small>':button(canEdit?'แก้ไข':'ดูข้อมูล','edit-booking',b.id);
    return '<div class="stay-row">'+cells.map((v,i)=>'<span data-title="'+headers[i]+'">'+esc(v||'—')+'</span>').join('')+action+'</div>';
  }
  const ticketReads=new Map();
  async function ticketData(doc){
    if(doc.ticketFields)return doc.ticketFields;
    if(!ticketReads.has(doc.id))ticketReads.set(doc.id,(async()=>{
      const {readTicket}=await import('./lib/fvsb-ticket.mjs');
      const response=await fetch('/api/operations?action=fvsb.download&id='+encodeURIComponent(doc.id),{credentials:'same-origin',cache:'no-store'});
      if(!response.ok)throw Error();
      const values=await readTicket(new File([await response.blob()],'ticket.pdf',{type:'application/pdf'}));
      if(!values.flightNo||!values.time||!values.date||!values.arrivalTime||!values.origin||!values.destination)throw Error();
      return values;
    })().catch(()=>api('fvsb.ticketFields',{id:doc.id})));
    try{return await ticketReads.get(doc.id);}catch(error){ticketReads.delete(doc.id);throw error;}
  }
  async function fillTicketCard(card){
    const id=card.dataset.ticketCard;
    const doc=state().documents.find(d=>d.id===id&&d.file);
    if(!record.grant.personal||!doc)return;
    const status=card.querySelector('small');
    try{
      const b=state().bookings.find(b=>b.id===card.dataset.ticketBooking);
      const data=await ticketData(doc);
      const filled=ticketBooking(b,data);
      const f={...filled.details,date:filled.date,time:filled.time};
      if(!card.isConnected)return;
      if(filled===b||!f.flightNo||!f.origin||!f.destination||!f.date||!f.time||!f.arrivalTime){
        status.textContent='อ่านรายละเอียดเที่ยวบินไม่ครบ · โปรดตรวจ PDF';
        return;
      }
      const [departure,arrival]=card.querySelectorAll('.ft-times div');
      const [pnr,ref]=card.querySelectorAll('.ft-refs b');
      const day=card.querySelector('.ft-banner span');
      const planned=day.textContent;
      day.textContent=ticketDate(f.date);
      card.querySelector('.ft-banner strong').textContent=[f.airline,f.flightNo].filter(Boolean).join(' · ');
      departure.firstChild.textContent='ออก · '+f.origin;
      arrival.firstChild.textContent='ถึง · '+f.destination;
      departure.querySelector('b').textContent=f.time;
      arrival.querySelector('b').textContent=f.arrivalTime;
      if(f.pnr&&pnr.textContent==='—')pnr.textContent=f.pnr;
      if(f.travelCue&&ref.textContent==='—')ref.textContent=f.travelCue;
      status.textContent='ข้อมูลจาก E-ticket'+(planned!==day.textContent?' · วันที่ในรายการจอง '+planned+' ต่างจากตั๋ว':'');
    }catch{
      ticketReads.delete(id);
      if(card.isConnected)status.textContent='อ่าน E-ticket ไม่สำเร็จ · โปรดเปิด PDF เพื่อตรวจสอบ';
    }
  }
  async function fillRoute(el){
    const m=movement(el.dataset.fvAirport);
    if(!m)return;
    const code=m.direction===state().policy.hoDirection?'HO':'HI';
    let nearest='',notice='',suggestedName='';
    if(record.grant.personal&&editable()){
      try{({airport:nearest,suggestedName=''}=await lookups.read(JSON.stringify([record.scope,m.id,m.personId,person(m.personId)?.name]),()=>api('fvsb.airport',{id:m.id})));}
      catch(e){notice=e.message;}
    }
    if(!el.isConnected)return;
    const bookings=state().bookings.filter(b=>b.rotationId===m.rotationId&&b.type==='Flight'&&b.status!=='Cancelled'&&(b.movementId===m.id||b.members?.includes(m.id)));
    const plan=flightPlan({...defaultPolicy,...state().policy},rotation().date,m,person(m.personId));
    const pickerLeg=airportLeg(code,nearest);
    if(code==='HO'&&pickerLeg.origin)pickerLeg.destination='BKK/DMK';
    if(code==='HI'&&pickerLeg.destination)pickerLeg.origin='BKK/DMK';
    mountFlightPicker(el,m,pickerLeg,plan.travelDate);
    const format=label=>'<div>'+esc(label).replace(/\b([A-Z]{3})(?= \(|$)/g,'<b>$1</b>')+'</div>';
    el.innerHTML=(bookings.length?bookings:[{date:plan.travelDate}]).map(b=>{
      const route=routeText(code,nearest,b.details||pickerLeg).split(' → ');
      const leg=airportLeg(code,nearest);
      const side=leg.origin&&leg.destination?'เส้นทาง':code==='HO'?'ต้นทาง':'ปลายทาง';
      const source=nearest?'Crew’s details / Nearest Airport ('+side+')':'Nearest Airport · '+(notice||'ไม่พบข้อมูล');
      const difference=routeDiffers(leg,b.details);
      const suggestion=suggestedName?' · ชื่อใกล้เคียง '+suggestedName+' (โปรดตรวจสอบ)':'';
      return '<div><span title="'+esc(source)+'">'+esc(ticketDate(b.date)+(!nearest||suggestion||difference?' · '+source+suggestion+(difference?' · '+nearest:''):''))+'</span>'+
        '<div class="ft-path">'+route.map(format).join('<span>→</span>')+'</div></div>';
    }).join('');
  }
  async function fillPlanSessions(box){
    const m=movement(find('[data-training-summary]')?.dataset.trainingSummary),r=rotation();
    if(!m||!r)return;
    try{
      const plan=await lookups.read('plans:'+record.scope,()=>api('fvsb.trainingPlan'));
      if(!root.contains(box))return;
      const p=plan.crew.find(x=>x.id===m.personId);
      const items=relatedTraining(plan.plans,p,r.date,m.direction===state().policy.hoDirection?'HO':'HI');
      const issues=clashes(items,plan.crew,today).filter(x=>x.id===m.personId);
      box.innerHTML='<strong>Training Planner</strong>'+items.map(t=>{
        const risk=issues.find(x=>x.plan===t.id);
        return '<div class="fs-cert-row"><span>'+esc(t.course)+'<br><small>'+esc(t.provider)+' · '+esc(t.start)+(t.start!==t.end?' – '+esc(t.end):'')+'</small></span><div>'+esc(outcome(t,m.personId))+(risk?'<br><b data-kind="expired">'+esc(risk.reason)+'</b>':'')+'</div></div>';
      }).join('')+(items.length?'':'<small> · ไม่มีรอบอบรมที่เกี่ยวข้อง</small>');
    }catch{box.textContent='ตรวจ Training Planner ไม่ได้ · ตรวจสิทธิ์หรือโหลดใหม่'}
  }
  async function fillTraining(summary,detail){
    const crew=person(movement(summary.dataset.trainingSummary)?.personId);
    const round=rotation();
    const displayMessage=text=>{
      summary.textContent=text;
      if(detail)detail.textContent='Training Record · '+text;
    };
    if(!crew||!round)return displayMessage('ไม่พบข้อมูลลูกเรือ');
    try{
      const data=await lookups.read('training:'+record.scope,()=>api('fvTraining'));
      if(!root.contains(summary))return;
      const on=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date());
      const result=rotationTraining(data,crew.name,on,round.date);
      if(result.message)return displayMessage(result.message);
      summary.dataset.kind=result.kind;
      summary.textContent=result.summary+(result.alerts.length>1&&result.alerts.some(a=>a.kind!==result.kind)?' · รวม '+result.alerts.length+' รายการที่ต้องดู':'');
      if(!detail)return;
      const row=({code,kind,date,label})=>'<div class="fs-cert-row"><span>'+esc(certCourses[code][1])+'</span><div><span data-kind="'+kind+'">'+esc(label)+'</span>'+
        (date?'<time datetime="'+date+'">'+esc(ticketDate(date))+'</time>':'')+'</div></div>';
      const others=result.items.slice(result.alerts.length);
      detail.innerHTML='<div class="fv-bar"><strong>Training Record</strong><small>วันเดินทาง '+esc(ticketDate(round.date))+'</small></div>'+
        result.alerts.map(row).join('')+(others.length?'<details><summary>อายุเกิน 90 วัน ('+others.length+')</summary>'+others.map(row).join('')+'</details>':'');
    }catch(error){
      if(!root.contains(summary))return;
      displayMessage(error.status===403?'ไม่มีสิทธิ์ดู Training Record':'โหลด Training Record ไม่สำเร็จ');
    }
  }
  function compactFlow(r,data,taskRow,canEdit){
    const {rows,groups,done}=data;
    const current=composer?mailStage(composer):compactStep(timeline.step??(rows.length?4:0));
    const labels={0:'รับ Crew List',4:'Service Management',[notifyCrew]:'แจ้งลูกเรือ',2:'แจ้งกัปตัน'};
    const selected=rows.find(x=>x.m.id===timeline.person)||rows[0];
    const mid=selected?.m.id||'';
    if(current===4&&!composer){timeline.person=mid;timeline.step=4;}
    const maps=new Map(rows.map(x=>[x.m.id,individualServices(state(),x,done,record.grant)]));
    const list=maps.get(mid)||[];
    const index=list.findIndex(x=>x.types.includes(timeline.service));
    const progress=row=>checkProgress(maps.get(row.m.id));
    const stats=row=>{
      const {n,total,complete}=progress(row);
      return chip(complete?'✓':total?n+'/'+total:'—',complete?'ready':total?'wait':'');
    };
    const finished=rows.filter(row=>progress(row).complete).length;
    const tracked=rows.filter(row=>progress(row).total>0).length;
    const totalText=tracked?'บริการครบ '+finished+'/'+tracked:'ยังไม่มีรายการ';
    const notices=new Map(rotationDrafts(r).filter(d=>isCrewManifest(d.template)&&d.template===manifestFor(d.movementId)).map(d=>[d.movementId,d.mailStatus]));
    const notified=row=>['Sent','Confirmed','Waiting for Reply'].includes(notices.get(row.m.id));
    const sentCount=rows.filter(notified).length;
    const sentText='แจ้งแล้ว '+sentCount+'/'+rows.length+' คน';
    function noticeActions(row){
      const id=row.m.id,template=manifestFor(id);
      const status=notices.get(id);
      const label=({Sent:'แจ้งแล้ว',Confirmed:'ยืนยันแล้ว','Waiting for Reply':'รอตอบกลับ',Draft:'บันทึกร่างแล้ว'})[status]||'ยังไม่แจ้ง';
      return chip(label,notified(row)?'ready':status?'wait':'')+
        (template?mailLink(0,row.code+' · '+row.person?.name,id,template):'');
    }
    const hints=[groups[0].status==='done'?'ตรวจแล้ว '+rows.length+' คน':'รายชื่อ '+rows.length+' คน',tracked?totalText+' คน':totalText,sentText,'สรุป Crew Change'];
    const mail=(name,template,step=4,who=mid)=>editable()?mailLink(step,name,who,template,true).replace(' Compose Email</button>',' '+esc(name)+'</button>'):'';
    const rail=compactStages.map((num,i)=>{
      const complete=i===0?groups[0].status==='done':i===1?tracked>0&&finished===tracked:num===notifyCrew?rows.length>0&&sentCount===rows.length:state().emailDrafts?.some(d=>d.rotationId===r.id&&d.template==='vessel-brief'&&d.mailStatus==='Sent');
      return '<div class="fv-stop '+(complete?'done':'later')+'"><button type="button" data-fv="stage" data-id="'+num+'" aria-current="'+(current===num?'step':'false')+'"><span>'+(complete&&current!==num?'✓':i+1)+'</span><div><strong>'+labels[num]+'</strong><small>'+hints[i]+'</small></div></button></div>';
    }).join('');
    function group(row){
      return '<strong>'+esc(row.person?.name)+'</strong><small>'+esc(row.person?.position||row.person?.classification)+'</small>';
    }
    const roster=interactive=>['HO','HI'].map(code=>{
      const members=rows.filter(x=>x.code===code);
      return '<div class="fs-group">'+code+' · '+(code==='HO'?'ขึ้นเรือ':'ลงเรือ')+' ('+members.length+')</div>'+members.map(row=>{
        const initials=(row.person?.name||'').trim().split(/\s+/).slice(0,3).map(w=>w[0]).join('').toUpperCase();
        const name=group(row);
        return interactive?`<button type="button" class="fs-person" data-fv="fs-person" data-id="${esc(row.m.id)}" aria-pressed="${row===selected}"><span class="fs-avatar" aria-hidden="true">${esc(initials)}</span><span class="fs-name">${name}</span>${stats(row)}</button>`:
          '<div class="fv-bar fs-member"><span>'+name+'</span><div class="fv-actions">'+(current===notifyCrew?noticeActions(row):current===0?'':stats(row)+chip(row.ready?'พร้อม':'รอตรวจ',row.ready?'ready':'wait'))+
          (current===0&&canEdit?button('แก้ไข','edit-movement',row.m.id):current===2?button('ดูบริการ','fs-person',row.m.id):'')+'</div></div>';
      }).join('');
    }).join('');
    const cueButton=id=>canFinance()&&r.phase!=='Closed'&&(canEdit||id&&financeEditor())?button('Travel Cue · Invoice','cue',id):'';
      const line=(t,label,manual=false)=>{
        const locked=!canEdit||!t||t.restricted||t.compliance||(t.requiresAttachment&&!(t.workflow==='Flight'&&record.grant.personal&&state().documents.some(d=>d.taskId===t.id&&d.file)))||(!manual&&t.bookingConfirmed)||t.nationalityReview;
        const control='<input type="checkbox" aria-label="'+esc(label)+'" '+(t?'data-fv-check="'+esc(t.id)+'" ':'')+(t&&done(t)?'checked ':'')+(locked?'disabled':'')+'>';
        return '<div class="ft-check"><label class="ft-tap">'+control+'</label>'+(t?button(label,'edit-task',t.id):'<span>'+label+'</span>')+'</div>';
      };
    const arrivals=selected?.code==='HI'?{home:'เดินทางกลับบ้านเอง'}:{BKK:'พบคนรถที่ BKK (สุวรรณภูมิ)',DMK:'พบคนรถที่ DMK (ดอนเมือง)',hotel:'เดินทางไปโรงแรมเอง'};
    const meeting=selected?.m.flightMode==='agent'?selected.m.agentMeeting||'':selected?.m.flightMode||'';
    function stayPanel(s){
      const hi=selected.code==='HI';
      const skip=hi&&selected.m.noHotel;
      const ride=transportDefaults(s.records,r.date,skip,selected.code);
      const check=(i,kind,label)=>{
        const t=s.checks[i];
        if(t)return line(t,label,true);
        return '<label class="ft-check"><input type="checkbox" data-stay-check="'+kind+'" '+(!canEdit?'disabled':'')+'>'+label+'</label>';
      };
      const rows=type=>s.records.filter(b=>b.type===type);
      const group=type=>{
        const hotel=type==='Hotel';
        const headers=hotel?['ชื่อโรงแรม','Check-in','Check-out']:['Date','From','To','Provided by'];
        const pending=pendingStays.get(selected.m.id+':'+type);
        const saved=rows(type).map(b=>stayRow(b,canEdit)).join('')+(pending?stayRow(pending.input,false,true):'');
        const start=selected.code==='HO'?plus(r.date,-1):r.date;
        const inputs=hotel?select('bookingType','Booking type',invoiceBookingTypes,'Crew change')+field('vendor','ชื่อโรงแรม','','text','required')+
          field('inTime','เวลาเข้า','','time')+field('outTime','เวลาออก','','time')+field('checkIn','Check-in',start,'date','required')+field('checkOut','Check-out',plus(start,1),'date','required'):
          field('time','เวลารับ','','time')+field('date','Date',r.date,'date','required')+field('pickup','From',ride.pickup,'text','required')+
          field('destination','To',ride.destination,'text','required')+
          select('provider','Provided by',['GAC','Sub'],'GAC');
        return '<div class="stay-list '+(hotel?'stay-hotel':'stay-car')+'">'+
          (saved?'<div class="stay-row stay-head">'+headers.map(h=>'<span>'+h+'</span>').join('')+'</div>'+saved:'')+
          (canEdit&&!pending&&!(hotel&&skip)?'<details><summary>+ เพิ่มบรรทัด</summary><form class="stay-row" data-stay="'+type+'">'+inputs+'<button type="submit" class="secondary">บันทึก</button></form></details>':'')+'</div>';
      };
      const hotel=hotelKey(rows('Hotel')[0]?.vendor);
      const key=selected.code==='HO'?(selected.person.classification==='Crew'?'kantary':''):hotel&&hotel!=='kantary'?hotel:'';
      const invoice=type=>canFinance()?button(type+' Invoice','stay-invoice',type):'';
      return '<div class="ft-panel ft-compact stay-panel">'+
        (hi?'<label class="ft-check"><input type="checkbox" data-no-hotel="'+esc(selected.m.id)+'" '+(skip?'checked ':'')+(canEdit?'':'disabled')+'>ไม่ต้องการโรงแรม</label>':'')+
        (skip?(rows('Hotel').length?'<small>ยังมีรายการจองโรงแรมเดิม การเลือกนี้ไม่ยกเลิกการจอง</small>'+group('Hotel'):''):
          check(0,'HotelMail','ส่งเมลจองโรงแรม')+
          check(1,'Hotel','ยืนยันห้องพักและวันเข้าพัก')+group('Hotel'))+
        check(skip?0:2,'Transportation','จัดรถรับ-ส่ง')+
        (arrivals[meeting]?'<div class="ft-route ft-inset">'+esc(arrivals[meeting])+'</div>':'')+group('Transportation')+
        '<div class="fv-actions">'+(skip?'':mail('Compose Email',key?'hotel-'+key:'hotel'))+(!skip||rows('Hotel').length?invoice('Hotel'):'')+invoice('Transportation')+'</div></div>';
    }
    function serviceDetails(s,i,actions){
      const editBooking=type=>canEdit?button('+ '+type,'fs-add',type):'';
      const p=selected.person;
      const labels={Hotel:'ยืนยันห้องพักและวันเข้าพัก',Transportation:'ยืนยันรถรับส่งและจุดนัดหมาย',Meals:'ตรวจสอบค่าอาหารและผู้รับผิดชอบ',Training:'ยืนยันการจองอบรม',Medical:'ยืนยันนัดตรวจสุขภาพ'};
      const title=t=>{
        if(labels[t.service])return labels[t.service];
        if(t.key?.endsWith('medical-step-request'))return 'รับคำขอตรวจสุขภาพ';
        if(t.key?.endsWith('medical-step-notify'))return 'แจ้งวันและเวลานัดให้ลูกเรือ';
        if(t.evidence)return 'ตรวจสอบเอกสาร '+t.evidence;
        if(t.key?.endsWith(':training-cost'))return 'รวบรวมค่าอบรม โรงแรม ตั๋ว และรถรับส่ง';
        if(t.key?.endsWith(':training-ref'))return 'รับเลขอ้างอิงจาก '+state().policy.trainingReferenceContact;
        return t.title;
      };
      const main=s.checks;
      const dateTime=b=>[ticketDate(b.date),b.time].filter(Boolean).join(' · ');
      function booking(b){
        const d=b.details||{};
        let items;
        if(b.type==='Training'){
          const cert=state().documents.find(doc=>doc.id===d.certificateId&&doc.personId===p.id);
          items=[['หลักสูตร',d.course],['รวมค่าใช้จ่าย',b.consolidated?'ครบแล้ว':'รอตรวจสอบ'],['Certificate',cert?.label],['วันหมดอายุ',ticketDate(cert?.expiry)]];
        }else items=[['ผู้รับผิดชอบ',b.pic],['ผู้ติดต่อ',state().contacts.find(c=>c.id===b.contactId)?.name]];
        const label=b.type;
        items.unshift(['วันที่',dateTime(b)]);
        return '<section class="ft-card ht-book"><div class="ft-banner"><strong>'+esc(label)+'</strong>'+chip(b.status,['Completed','Confirmed'].includes(b.status)?'ready':'wait')+'</div>'+
          '<div class="ht-vendor"><strong>'+esc(b.vendor||label)+'</strong>'+button(canEdit?'แก้ไข':'ดูข้อมูล','edit-booking',b.id)+'</div>'+
          '<div class="ht-values">'+items.map(([k,v])=>'<div><span>'+esc(k)+'</span><b>'+esc(v||'—')+'</b></div>').join('')+'</div>'+
          '<div class="ft-refs">'+(b.type==='Training'?esc(state().policy.trainingReferenceContact)+' Ref':'Ref.')+' <b>'+esc(b.reference||'—')+'</b></div></section>';
      }
      const docs=i===4?['Visa','Work Permit','Urgent Work Permit']:i===3?['Training']:[];
      const records=docs.map(kind=>state().documents.filter(doc=>doc.kind===kind&&doc.personId===p.id).sort((a,b)=>(b.expiry||'').localeCompare(a.expiry||''))[0]).filter(Boolean);
      const validity=records.map(doc=>{
        const early=doc.expiry&&doc.expiry<r.date;
        return '<div class="ft-document'+(early?' early':'')+'"><strong>'+esc(doc.kind)+'</strong><span>'+esc(doc.label)+'</span><span>'+esc(early?'หมดก่อนวันเดินทาง · ':doc.expiry?'หมดอายุ · ':'ยังไม่ระบุวันหมดอายุ')+esc(doc.expiry?ticketDate(doc.expiry):'')+'</span></div>';
      }).join('');
      const detail=i===3?'Training · '+state().policy.trainingReferenceContact:'Visa & Work Permit · ตรวจอายุเอกสาร ณ วันเดินทาง';
      return '<div class="ft-panel fs-content ft-compact ht-short'+(i>1?' ft-extra':'')+'">'+
        (i===3?'<div class="fs-certs" data-training-plans>กำลังตรวจ Training Planner…</div><div class="fs-certs" data-training-items>กำลังตรวจ Training Record…</div>':'')+
        (s.applicable?'<div class="ft-route">'+esc(ticketDate(r.date)+' · '+detail)+'</div>':'<small>ยังไม่ได้ระบุบริการนี้สำหรับรอบงาน</small>')+
        main.map(t=>line(t,title(t))).join('')+'<div class="ht-grid">'+s.records.map(booking).join('')+'</div>'+validity+
        '<div class="fv-actions">'+s.types.filter(t=>t!=='Meals').map(editBooking).join('')+(canEdit&&i>1?button('แนบเอกสาร','fs-doc',s.types[0]):'')+actions+'</div></div>';
    }
    function flights(s,actions){
      const {records,checks}=s;
      const [request,reconfirm,issue,ticket]=checks;
      const files=ticket&&record.grant.personal?flightTickets(state().documents,ticket.id):[];
      const current=files.at(-1);
      const upload=ticket&&canEdit&&record.grant.personal?'<label class="ft-upload" data-ticket="'+esc(ticket.id)+'"><b>'+(current?'เปลี่ยนตั๋ว':'+ Flight ticket')+'</b> ลากไฟล์หรือคลิกเลือก<small>MSG, EML ≤ 3 MB · PDF, PNG, JPG ≤ 2 MB</small><input type="file" accept=".msg,.eml,.pdf,.jpg,.jpeg,.png" data-ticket-input></label>':'';
      const links=current?'<div class="ft-inset fv-actions"><span style="overflow-wrap:anywhere;min-width:0">'+attachment(current.id,current.label||'Flight ticket')+'</span>'+(canEdit?button('ลบไฟล์','remove-ticket',current.id):'')+'</div>':'';
      const flightLine=(t,label)=>checks.length?line(t,label):'';
      const cards=records.map(b=>{
        const d=b.details||{}, {pnr,ref}=passengerTicket(b,mid);
        const source=current&&(current.ticketFields||/\.pdf$/i.test(current.label))&&
          (current.bookingId===b.id||!current.bookingId&&records.length===1)&&
          (!d.flightNo||!b.time||!d.origin||!d.destination||!d.arrivalTime||pnr==='—'||ref==='—')?current:null;
        const confirmed=['Confirmed','Completed'].includes(b.status);
        const heading=confirmed&&ticket&&done(ticket)?'E-ticket จาก Travel Cue':'การจอง · '+esc(b.status);
        return '<div class="ft-inset"><div class="ft-source"><strong><svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.6" aria-hidden="true"><path d="M2 5h20v5a2 2 0 0 0 0 4v5H2v-5a2 2 0 0 0 0-4zM14 5v3m0 2v4m0 2v3"/></svg> '+heading+'</strong>'+button(canEdit?'แก้ไขข้อมูล':'ดูข้อมูล','edit-booking',b.id)+'</div>'+
        '<div class="ft-card"'+(source?' data-ticket-booking="'+esc(b.id)+'" data-ticket-card="'+esc(source.id)+'"':'')+'><div class="ft-banner"><strong>'+esc([d.airline,d.flightNo].filter(Boolean).join(' · ')||'รอข้อมูลเที่ยวบิน')+'</strong><span>'+esc(ticketDate(b.date))+'</span></div>'+
        '<div class="ft-times"><div>ออก · '+esc(d.origin||'—')+'<b>'+esc(b.time||'—')+'</b></div><span>'+flowIcon(0)+'</span><div>ถึง · '+esc(d.destination||'—')+'<b>'+esc(d.arrivalTime||'—')+'</b></div></div>'+
        '<div class="ft-refs"><span>PNR <b>'+esc(pnr)+'</b></span><span>Travel Cue Ref <b>'+esc(ref)+'</b></span></div>'+(source?'<small role="status">กำลังอ่าน E-ticket…</small>':'')+'</div></div>';
      }).join('');
      const setup=!r.detailedWorkflow&&issue&&canEdit&&phases.indexOf(r.phase)<4;
      const locked=!canEdit||selected.m.executed||['Executed','Reconciliation'].includes(r.phase);
      const agent=s.mode==='agent';
      const control=' data-arrival="'+esc(mid)+'" '+(locked?'disabled':'');
      const noFlight='<label class="ft-check"><input type="checkbox" value="none" '+control+(s.mode==='none'?' checked':'')+'>ไม่มีเที่ยวบิน</label>';
      const choices=s.mode==='none'?'<div class="ft-route ft-arrival">'+noFlight+'</div>':selected.code==='HI'?
        '<div class="ft-route ft-arrival"><label class="ft-check"><input type="checkbox" value="home" '+control+(s.mode==='home'?' checked':'')+'>เดินทางกลับบ้านเอง</label>'+(s.mode?'':noFlight)+'</div>':
        selected.code==='HO'?'<div class="ft-route ft-arrival">'+
        '<label class="ft-meet">การเดินทาง<select'+control+'>'+opts({'':agent?'ยังไม่ระบุจุดนัดพบ':'จองผ่าน Travel Cue',...arrivals},meeting)+'</select></label>'+
        '<label class="ft-check"><input type="checkbox" value="agent" '+control+(agent?' checked':'')+'>เอเจนต์ต่างประเทศจองตั๋วแล้ว</label>'+(s.mode?'':noFlight)+
        (agent?'<label>รายละเอียดเที่ยวบิน<textarea data-agent-flight rows="2" maxlength="1000" placeholder="เช่น TG318 · 4 Jan 2027 · BOM → BKK · 23:20 – 05:05 (+1)" '+(locked?'readonly':'')+'>'+esc(selected.m.agentFlight||'')+'</textarea></label>'+
          (locked?'':'<div class="fv-actions">'+button('บันทึกรายละเอียดเที่ยวบิน','save-agent-flight',mid)+'</div>'):'')+'</div>':'';
      if(s.mode)return '<div class="ft-panel ft-compact">'+choices+(records.length?'<small>ยังมีรายการจองเดิม โปรดตรวจสอบแยกต่างหาก</small>'+cards:'')+'</div>';
      return '<div class="ft-panel ft-compact">'+choices+(setup?'<small>สร้าง Checklist ทั้งรอบเพื่อเปิดรายการตรวจเส้นทางและรับ E-ticket</small>':'')+flightLine(request,'ขอราคา และ รายละเอียดเที่ยวบิน')+
        '<div class="ft-route ft-inset" data-fv-airport="'+esc(mid)+'">กำลังตรวจ Crew’s details…</div>'+
        '<details class="ft-inset fp-options" data-picker><summary>เลือกเที่ยวบิน</summary></details>'+
        flightLine(reconfirm,'ขอการยืนยันราคา และ เที่ยวบินล่าสุด')+
        flightLine(issue,'ยืนยันออกเอกสารเที่ยวบิน')+
        flightLine(ticket,'รับ E-ticket และ กรอก Ref. เอกสาร')+upload+links+cards+
        '<div class="fv-actions">'+actions+(records.length<2?cueButton(records[0]?.id||''):'')+
        (setup?button('สร้าง Checklist ทั้งรอบ','generate',r.id):'')+
        '</div>'+
        '</div>';
    }
    const medical=record.grant.medical&&selected?reportStatus(state().documents,selected.m.personId,today,r.date):{};
    const certificate=record.grant.medical&&selected?reportStatus(state().documents,selected.m.personId,today,r.date,true):{};
    const medLine=(name,status)=>'<div class="ft-route fv-bar"><strong>'+name+' · วันหมดอายุ</strong><span>'+esc([medicalDate(status.expiry),expiryWarning(status)].filter(Boolean).join(' · '))+'</span></div>';
    function medicalPanel(s,actions){
      const report=medLine('Medical report',medical)+(certificate.expiry?medLine('คร.5',certificate):'');
      if(selected.code!=='HI')return '<div class="ft-panel ft-compact">'+report+'</div>';
      const form=(b={})=>{
        const d=b.details||{};
        const pick=(name,title,values,v)=>'<fieldset><legend>'+title+'</legend><div class="fv-med-options">'+
          values.map(([value,label])=>'<label><input type="radio" name="'+name+'" value="'+esc(value)+'" required '+(v===value?'checked':'')+'><span>'+label+'</span></label>').join('')+'</div></fieldset>';
        const title=b.id?esc([ticketDate(b.date),b.time,d.program,d.kor5&&'คร 5 · '+d.kor5,b.status].filter(Boolean).join(' · ')):'นัดตรวจสุขภาพ';
        if(!canEdit)return '<p>'+title+'</p>';
        return '<details class="fv-med-block" '+(!b.id&&!s.records.length?'open':'')+'><summary>'+title+'<small>'+esc(b.vendor||hospital)+'</small></summary>'+
          '<form class="fv-med-form" data-medical="visit" data-id="'+esc(b.id||'')+'" data-mid="'+esc(mid)+'">'+
          '<div class="fv-med-when">'+field('date','วันนัดตรวจ',b.date||'','date','required')+field('time','เวลา',b.time||'','time')+
          select('status','สถานะ',['Planned','Requested','Confirmed','Completed',...(b.id?['Cancelled']:[])],b.status||'Planned')+
          '</div><small class="fv-med-age" role="status">'+(b.id?'หากเปลี่ยนวันนัด กรุณายืนยันโปรแกรมและ คร.5 ใหม่':'เลือกวันนัดเพื่อดูโปรแกรมที่แนะนำตามอายุ')+'</small>'+
          pick('program','โปรแกรมตรวจ',[[programs[0],'Medco 1'],[programs[1],'Medco 2']],d.program)+
          pick('kor5','ขอใบรับรอง คร.5',[['yes','ขอ'],['no','ไม่ขอ']],d.kor5)+
          '<div class="fv-med-save">'+field('remarks','หมายเหตุ',b.remarks||'','text','maxlength="1200" placeholder="ระบุเพิ่มเติมถ้ามี"')+
          '<button class="primary" type="submit">บันทึกนัด</button></div></form></details>';
      };
      return '<div class="ft-panel ft-compact fv-med">'+report+
        (canEdit?'':'<strong>'+hospital+'</strong>')+s.records.map(form).join('')+(canEdit?form():'')+
        s.checks.map(t=>line(t,t.service?'ยืนยันนัดตรวจ':t.key.endsWith('-notify')?'แจ้งวันนัดลูกเรือ':'รับคำขอตรวจสุขภาพ')).join('')+
        '<div class="fv-actions">'+actions+'</div></div>';
    }
    function panel(s,i){
      const opened=index===i;
      const summary=i===2&&!s.restricted?(opened?'':[medicalDate(medical.expiry),expiryWarning(medical),certificate.expiry&&expiryWarning(certificate)&&'คร.5 '+expiryWarning(certificate)].filter(Boolean).join(' · ')):s.mode==='none'?'✓ ไม่มีเที่ยวบิน':s.mode==='home'?'✓ เดินทางกลับบ้านเอง':s.mode?(s.mode==='agent'?'✓ เอเจนต์จองแล้ว'+(meeting?' · '+(meeting==='hotel'?'ไปโรงแรมเอง':meeting):''):s.mode==='hotel'?'✓ ไปโรงแรมเอง':'✓ พบรถที่ '+s.mode):s.restricted?'จำกัดสิทธิ์':!s.applicable?(i===3?'ไม่มีงานจอง':'ไม่เกี่ยวข้อง'):s.finished?'✓ ครบแล้ว':s.total?s.complete+'/'+s.total+' · ค้าง':'ไม่มีรายการ';
      const header=`<button type="button" class="fs-head" data-fv="fs-service" data-id="${s.types[0]}" aria-expanded="${opened}"><span class="fs-icon">${flowIcon(i)}</span><strong>${s.title}${i===3?'<small class="fs-cert-alert" data-training-summary="'+esc(mid)+'" aria-live="polite">กำลังตรวจใบรับรอง…</small>':''}</strong>${summary?chip(summary,i===2&&!s.restricted?(expiryWarning(medical)||expiryWarning(certificate)?'wait':''):s.finished?'ready':s.total?'wait':''):''}<span class="fs-chevron"></span></button>`;
      if(!opened)return header;
      if(i===2&&!record.grant.medical)return header+'<p class="fs-box">ต้องมีสิทธิ์ Medical เพื่อดูรายละเอียด</p>';
      let actions=mail('Compose Email',serviceTemplate(s.types[0]));
      if(i===4&&!record.grant.personal)return header+'<p class="fs-box">ต้องมีสิทธิ์ Personal documents เพื่อดูรายละเอียด</p>';
      if(i===2)return header+medicalPanel(s,actions);
      if(i===0)return header+flights(s,actions);
      if(i===1)return header+stayPanel(s);
      return header+serviceDetails(s,i,actions);
    }
    const captain=current===2;
    function roundActions(){
      const next=phases[phases.indexOf(r.phase)+1];
      const advance=next&&(next==='Closed'?financeEditor()&&r.review:editable())&&!(next==='Executed'&&r.flights?.length);
      const tasks=state().tasks.filter(t=>t.rotationId===r.id&&!t.withdrawn&&!['Cancelled','Not Applicable'].includes(t.status));
      return '<details class="fs-ops"><summary>จัดการรอบงาน · '+esc(r.phase)+'</summary>'+
        '<div class="fv-actions">'+(advance?button('Move to '+next,'advance',r.id):'')+(canEdit?button('แนบเอกสาร','new-document'):'')+'</div>'+
        rotationTools(r,data)+'<details><summary>Checklist · '+tasks.filter(done).length+'/'+tasks.length+'</summary>'+tasks.map(taskRow).join('')+'</details>'+
        (canFinance()?costSummary(r.id)+grid(['Vendor','Reference','Amount','Status',''],state().financial.filter(f=>f.rotationId===r.id).map(f=>[esc(f.vendor),esc(f.reference),esc(money(f.amount,f.currency)),esc(f.status),button('Open','edit-financial',f.id)]))+(canEdit?button('Add line','new-financial',r.id):''):'')+'</details>';
    }
    const {n,total}=selected?progress(selected):{n:0,total:0};
    const page=()=>current===4&&selected?
      '<div class="fs-split"><section class="panel fs-people"><div class="fs-count"><h2>ลูกเรือ '+rows.length+' คน</h2>'+chip(totalText,tracked?'ready':'')+'</div>'+roster(true)+'</section><section class="panel fs-services">'+
      '<div class="fs-summary"><div class="fv-bar"><div><h2>'+esc(selected.person.name)+' '+chip(selected.code,'ready')+'</h2><small>'+esc(selected.person.position||selected.person.classification)+' · '+(selected.code==='HO'?'On-signer':'Off-signer')+'</small></div><strong>ครบ '+n+' / '+total+' รายการ</strong></div><div class="fs-track"><div style="width:'+(total?n/total*100:0)+'%"></div></div></div>'+
      list.map(panel).join('')+'<div class="fv-bar fs-footer"><span>'+(!tracked?'ยังไม่มีรายการ':finished===tracked?'ครบทุกช่องแล้ว':'ยังมีบริการค้าง '+(tracked-finished)+' คน')+'</span>'+button('แจ้งลูกเรือ →','stage',notifyCrew,true)+'</div></section></div>':
      current===notifyCrew?
      '<section class="panel"><div class="fv-bar"><h2>แจ้งลูกเรือ</h2>'+chip(sentText,rows.length&&sentCount===rows.length?'ready':'')+'</div>'+
      '<p>'+esc(r.date)+' · Chopper Manifest</p>'+(rows.length?roster(false):'<p>ยังไม่มีลูกเรือในรอบนี้</p>')+
      '<div class="fv-bar fs-footer"><small>บันทึกสถานะหลังส่งอีเมลใน Outlook</small>'+button('สรุปแจ้งกัปตัน →','stage','2',true)+'</div></section>':
      '<section class="panel"><h2>'+(captain?'สรุป Crew Change เพื่อแจ้งกัปตัน':'รับ Crew List')+'</h2><p>'+esc(r.date)+' · U-Tapao ⇄ FSO Suksan Salamander</p>'+roster(false)+
      (captain?'<p>'+chip(data.gate.ready?'พร้อม':'แผนเบื้องต้น · ยังไม่ผ่าน Readiness Check',data.gate.ready?'ready':'wait')+'</p>'+mail('ร่างอีเมลแจ้งกัปตัน','vessel-brief',2,'')+roundActions():
      groups[0].items.map(taskRow).join('')+'<div class="fv-actions">'+mail('ขอหรือทบทวน Crew List','crew-list',0,'')+(canEdit?button('บันทึกรับ Crew List','edit-intake',r.id)+button('Add movement','new-movement',r.id)+button('Generate checklist','generate',r.id):'')+(rows.length?button('Service Management →','stage','4',true):'')+'</div>')+'</section>';
    return '<div class="fv-timeline fs-layout"><section class="panel fv-rail"><div class="fv-bar"><h2>ขั้นตอนรอบงาน</h2><small>'+(compactStages.indexOf(current)+1)+' / '+compactStages.length+'</small></div><div class="fv-stops">'+rail+'</div>' + '</section><div class="fv-right">'+(composer?composePanel(composer,{short:labels[current],number:compactStages.indexOf(current)+1}):page())+'</div></div>';
  }
  function timelinePanel(r,data) {
    if (timeline.rotation!==r.id) Object.assign(timeline,{rotation:r.id,step:null,filter:data.rows.some(row=>!row.ready)?'pending':'all',page:0,person:'',service:''});
    const {gate,rows,done}=data;
    const step=compactStep(timeline.step??(rows.length?4:0));
    const canEdit=editable()&&r.phase!=='Closed';
    const taskRow=t=>{
      const m=movement(t.movementId), p=person(m?.personId);
      const checked=done(t);
      const restricted=t.compliance || t.requiresAttachment || t.bookingConfirmed || t.nationalityReview;
      const label=checked?(t.status==='Confirmed'?'ยืนยันแล้ว':'เสร็จแล้ว'):t.requiresAttachment?'รอหลักฐาน':t.status==='Not Started'?'รอเริ่ม':gate.pending.includes(t.id)&&['Confirmed','Completed'].includes(t.status)?'รอตรวจสอบ':t.status;
      const detail=[p?.name,t.pic,t.due?showDate(t.due):'',t.mandatory?'บังคับ':''].filter(Boolean).join(' · ');
      return `<div class="fv-todo"><input type="checkbox" data-fv-check="${esc(t.id)}" aria-label="${esc(t.title)}" ${checked?'checked':''} ${!canEdit||restricted?'disabled':''}>
        <button type="button" class="fv-task-name" data-fv="edit-task" data-id="${esc(t.id)}">${esc(t.title)}<small>${esc(detail)}</small></button>
        ${chip(label,checked?'ready':'wait')}</div>`;
    };
    return compactFlow(r,data,taskRow,canEdit);
  }
  function taskRows(tasks) {
    return grid(['Task','Personnel','Due','PIC','Status'],tasks.map(t=>[
      button(t.title,'edit-task',t.id),esc(person(movement(t.movementId)?.personId)?.name || '—'),
      showDate(t.due),esc(t.pic || '—'),chip(t.status,['Completed','Confirmed'].includes(t.status)?'ready':'')
    ]));
  }
  function roundPage() {
    const r=rotation();
    const rounds=state().rotations.slice().sort((a,b)=>a.date.localeCompare(b.date));
    const selector=select('fv-rotation','Rotation',emptyOption(Object.fromEntries(rounds.map(r=>[r.id,r.date+' · '+r.phase]))),r?.id);
    if (!r) return `<section class="panel">${heading('Rotation & Flow',selector)}
      <p>No rotation selected · ${esc(chosenDay)}</p>${editable()?button('Create rotation','new-rotation',chosenDay,true):''}</section>`;
    const data=rotationTimeline(state(),r);
    const n=plannerNumbers(state()).get(r.id)?.number;
    const planning=editable()&&phases.indexOf(r.phase)<4;
    const focus=data.rows.find(x=>timeline.rotation===r.id&&x.m.id===timeline.person)?.m.id||data.rows[0]?.m.id;
    return `<div class="fv-round-title fv-bar">
      <div><h2>Rotation &amp; Flow</h2>
      <div class="fv-crumb">${button('FSO Suksan Salamander','view','planner')}<span>/</span>
      <select aria-label="Rotation" name="fv-rotation">${opts(Object.fromEntries(rounds.map(x=>[x.id,x.id===r.id?'Rotation '+(n?'#'+n:'· '+x.phase):x.date+' · '+x.phase])),r.id)}</select>
      </div></div>
      <div class="fv-actions fs-date">${flowIcon(5)} ${esc(showDate(r.date))} ${r.date.slice(0,4)} · U-Tapao
      <details class="fv-more"><summary aria-label="ตัวเลือกรอบงาน">•••</summary><div data-round-menu>
      ${editable()?button('Drafts ('+rotationDrafts(r).length+')','drafts'):''}
      ${planning&&focus?button('แก้ไขบริการ','edit-movement',focus):''}
      ${planning?button('สร้าง Checklist ทั้งรอบ','generate',r.id)+button('แก้ไข Checklist','edit-checklist',r.id)+button('Add task','new-task',r.id):''}
      ${button('ดูรายการจอง','round-bookings',r.id)}</div></details></div></div>
      ${timelinePanel(r,data)}`;
  }
  function peoplePage() {
    const rows=state().people.filter(p=>applies(p.name+' '+p.company+' '+p.position,'') && (!statusFilter||p.classification===statusFilter));
    return `<section class="panel">${heading('Crew database',editable()?button('Add personnel','new-person','',true):'')}${filter('Find personnel',personnelTypes)}
    ${grid(['Name','Company','Position','Class','Nationality',''],rows.map(p=>[esc(p.name),esc(p.company),esc(p.position),
      esc(p.classification),esc(p.nationality),button(editable()?'Edit':'View','edit-person',p.id)]))}</section>`;
  }
  function transferBoard(bookings){
    const rides=bookings.filter(b=>b.type==='Transportation'&&b.status!=='Cancelled').sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
    if(!rides.length)return '';
    return '<details open><summary>Transport · '+rides.length+'</summary>'+grid(['Date / time','Route','Vehicle','Driver','Pax','Status'],rides.map(b=>{
      const d=b.details||{};
      const same=rides.some(x=>x!==b&&x.date===b.date&&x.time===b.time&&d.vehicle&&x.details?.vehicle===d.vehicle);
      const people=(b.members||[b.movementId]).map(id=>person(movement(id)?.personId)?.name).filter(Boolean);
      return [esc(b.date+' '+b.time),esc([d.pickup,d.destination].join(' → ')),esc(d.vehicle),esc(d.driver),esc(people.length+'/'+(d.seats||'—')+' '+people.join(', ')),same?chip('รถซ้ำ','wait'):chip(b.status)];
    }))+'</details>';
  }
  function servicesPage() {
    const bookings=state().bookings.filter(b=>applies(b.reference+' '+b.vendor+' '+(person(movement(b.movementId)?.personId)?.name||''),'')
      &&(!statusFilter||b.type===statusFilter));
    const activeTasks=state().tasks.filter(t=>!t.withdrawn&&t.service&&(!statusFilter||t.service===statusFilter));
    return `<section class="panel">${heading('Service bookings',editable()?button('Add booking','new-booking',rotationId,true):'')}${filter('Find reference, vendor or crew',serviceTypes)}
      ${transferBoard(bookings)}${bookingCards(bookings)}</section>
      <section class="panel">${heading('Service checklist')}${grid(['Task','Due','Status'],activeTasks.map(t=>[button(t.title,'edit-task',t.id),showDate(t.due),esc(t.status)]))}</section>`;
  }
  function bookingCards(bookings) {
    return `<div class="fv-cards">${bookings.map(b=>{
      const canEdit=editable() && state().rotations.find(r=>r.id===b.rotationId)?.phase!=='Closed';
      return `<article><div class="fv-bar"><strong>${esc(b.type)} ${esc(b.number)}</strong>${chip(b.status,b.status==='Confirmed'?'ready':'')}</div>
        <p>${esc(b.date)} ${esc(b.time)} · ${esc(b.vendor||'Vendor pending')}</p><p class="fv-sub">${esc(person(movement(b.movementId)?.personId)?.name||'Rotation booking')} · ${esc(b.reference||'No reference')}</p>
        ${b.details?.course?`<p>${esc(b.details.course)}</p><p class="fv-sub">Hotel ${esc(money(b.details.hotelCost || 0,b.currency))} · Flight ${esc(money(b.details.flightCost || 0,b.currency))}</p>`:''}
        ${b.details?.checkIn || b.details?.checkOut?`<p class="fv-sub">Stay ${esc(b.details.checkIn || '—')} → ${esc(b.details.checkOut || '—')} · ${esc(b.details.payer || 'Payer pending')}</p>`:''}
        ${b.members?.length>1?chip(b.members.length+' คน · '+b.split):''}
        ${owner()&&canEdit&&b.cost>state().limits?.[b.type+':'+b.currency]&&!b.approval?button('Approve','approve',b.id):''}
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
  function costSummary(id){
    const charges=state().bookings.filter(b=>b.rotationId===id&&b.status!=='Cancelled');
    const ledger=state().financial.filter(f=>f.rotationId===id);
    const currencies=[...new Set([...charges,...ledger].map(x=>x.currency))];
    return grid(['Currency','Estimated','Confirmed','Actual · reconciled'],currencies.map(code=>{
      const sum=(rows,fn)=>esc(money(rows.filter(x=>x.currency===code).reduce((n,x)=>n+fn(x),0),code));
      return [esc(code),sum(charges,b=>b.estimate??b.cost),sum(charges,b=>['Confirmed','Completed'].includes(b.status)?b.cost:0),sum(ledger,f=>f.status==='Reconciled'?f.amount:0)];
    }),'ยังไม่มีค่าใช้จ่าย');
  }
  let invoiceMonth='',invoiceType='',invoiceEdit=null;
  function invoiceTicket(b){
    if(!b.id||!record.grant.personal)return;
    const docs=state().documents.filter(d=>d.bookingId===b.id&&d.file&&d.kind==='Personal');
    if(new Set(docs.map(d=>d.taskId)).size===1)return docs.at(-1);
  }
  const invoiceLabels={missing:'รอ Invoice',pending:'รอตรวจ',variance:'ยอดต่าง',matched:'กระทบยอดแล้ว',cancelled:'ยกเลิก'};
  const writableInvoice=row=>canFinance()&&(editable()||financeEditor())&&row.round?.phase!=='Closed'&&row.status!=='cancelled';
  const invoiceNumber=n=>n==null?'—':(n/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  function showCue(bookingId,mid,imported={}){
    if(!canFinance()||(!editable()&&!financeEditor())||invoiceEdit)return say('กรุณาปิดรายการที่กำลังแก้ไขก่อน',true);
    const row=flightInvoices(state()).find(x=>x.b.id===bookingId);
    if(bookingId&&(!row||!writableInvoice(row)))return;
    const m=movement(mid);
    if(!row&&(!m||!editable()||m.rotationId!==rotation()?.id))return;
    const {b={},line,passengers=[]}=row||{},c=line?.cue;
    const names=passengers.map(p=>p.name).join(', ')||person(m?.personId)?.name||'';
    const doc=invoiceTicket(b);
    const flight=invoiceFlight(b,c?.flightDetails,imported.ticket?imported:doc?.ticketFields);
    const example='Thai Vietjet Air · VZ214 · BKK → KKC · 05.JAN.2027 · 17:25–18:30';
    const moneyField=(key,label,n,attrs='')=>field(key,label,n==null?'':currencyInput(n/100),'number','min="0" step="0.01" '+attrs);
    form={kind:'cue',ticket:imported.ticket,item:{id:line?.id,rotationId:b.rotationId||m.rotationId,bookingId,movementId:mid,remarks:line?.remarks}};
    dialog.innerHTML='<form class="fc-invoice"><div class="fv-bar"><h2 id="fv-dialog-title">Travel Cue · Invoice</h2>'+button('ปิด','close-dialog')+'</div>'+
      '<fieldset class="fv-form">'+select('bookingType','Booking type',invoiceBookingTypes,c?.bookingType||imported.bookingType||'Crew change')+
      field('passenger','Passenger name',c?.passenger||names,'text','required maxlength="500"')+
      field('reference','Document No.',line?.reference||imported.reference||'','text','required maxlength="180"')+
      field('documentDate','Document Date',c?.documentDate||imported.documentDate||'','date','required')+
      '<label>Flight details<textarea autocomplete="off" name="flightDetails" rows="2" required maxlength="1000" placeholder="'+example+'">'+esc(flight)+'</textarea></label>'+
      select('currency','Currency',['THB','USD','SGD','EUR','GBP'],line?.currency||imported.currency||b.currency||'THB')+
      moneyField('fare','Amount',c?.fare??line?.amount??imported.fare??(b.cost||null),'required')+
      moneyField('taxes','Taxes',c?.taxes??imported.taxes??0)+moneyField('total','Total',null,'readonly')+
      moneyField('credit','Credit Note',c?.credit??imported.credit??0)+'</fieldset>'+
      '<div class="fv-notice fv-error" role="alert"></div><div class="fv-bar"><strong data-net></strong>'+(imported.ticket?button('แนบตั๋วอย่างเดียว','attach-ticket'):'')+'<button type="submit" class="primary">บันทึก Invoice</button></div></form>';
    const f=dialog.querySelector('form'),el=f.elements;
    const details=el.flightDetails;
    details.onblur=()=>{details.value=invoiceFlightText(details.value);};
    if(!imported.ticket&&doc&&!doc.ticketFields&&/\.pdf$/i.test(doc.label)){
      ticketData(doc).then(values=>{
        if(details.isConnected&&details.value===flight)details.value=invoiceFlight(b,c?.flightDetails,values);
      }).catch(()=>{}); // Keep manual entry available for unreadable legacy tickets.
    }
    function update(){
      try{
        const gross=minorUnits(el.fare.value)+minorUnits(el.taxes.value);
        const net=gross-minorUnits(el.credit.value);
        el.total.value=currencyInput(gross/100);
        el.credit.setCustomValidity(net<0?'Credit Note ต้องไม่เกิน Total':'');
        f.querySelector('[data-net]').textContent='ยอดสุทธิ '+invoiceNumber(net)+' '+el.currency.value;
      }catch{el.total.value='';f.querySelector('[data-net]').textContent='';}
    }
    f.addEventListener('input',update);
    update();
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
  }
  function serviceInfo(b){
    const d=b.details||{};
    return b.type==='Hotel'?[b.vendor,stayDate(d.checkIn||b.date,d.inTime)+' – '+stayDate(d.checkOut,d.outTime)].join(' · '):
      [stayDate(b.date,b.time),[d.pickup||'—',d.destination||'—'].join(' → '),d.provider||b.vendor].filter(Boolean).join(' · ');
  }
  function invoiceDelete(line,writable){
    if(!writable||!line)return '';
    const locked=line.status!=='Pending';
    const label=locked?'ยกเลิกการกระทบยอดก่อนลบ':'ลบ Invoice '+(line.reference||'');
    return '<button type="button" class="secondary" data-fv="remove-invoice" data-id="'+esc(line.id)+'" title="'+esc(label)+'" aria-label="'+esc(label)+'" '+(locked?'disabled':'')+' style="min-width:36px;min-height:36px;line-height:1;color:'+(locked?'#8698a9':'#ae3434')+'"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg></button>';
  }
  function serviceLedger(type){
    if(!canFinance())return '<section class="panel">'+heading(type+' Invoice')+'<p role="alert">ต้องมีสิทธิ์ Finance เพื่อดูตารางนี้</p></section>';
    const hotel=type==='Hotel';
    const headers=['No.','Booking type','Document No.','Document date',...(hotel?['Hotel name','Crew name','Check In','Check out']:['Crew name','From','To']),'Currency','Amount','Taxes','Total','Status','ลบ'];
    const lines=new Map(state().financial.map(f=>[f.bookingId,f]));
    const rows=[];
    for(const b of state().bookings){
      if(b.type!==type)continue;
      const f=lines.get(b.id),d=b.details||{};
      const names=(b.members?.length?b.members:[b.movementId]).map(id=>person(movement(id)?.personId)?.name).filter(Boolean).join(', ');
      const round=state().rotations.find(r=>r.id===b.rotationId);
      const status=b.status==='Cancelled'?'Cancelled':f?.status||'รอ Invoice';
      const details=hotel?[b.vendor||f?.vendor,names,stayDate(d.checkIn,d.inTime),stayDate(d.checkOut,d.outTime)]:[names,d.pickup,d.destination];
      if(!applies([round?.date,b.date,...details,b.vendor,f?.vendor,f?.reference,f?.documentDate,f?.bookingType||d.bookingType,status].join(' ')))continue;
      const writable=(editable()||financeEditor())&&round?.phase!=='Closed'&&status!=='Cancelled';
      const ref=writable?button(f?.reference||(f?'แก้ไข':'+ Invoice'),'stay-bill',b.id):esc(f?.reference||'—');
      const taxes=f?.serviceTaxes??0;
      const values=[esc(f?.bookingType||d.bookingType||(hotel?'Crew change':'—')),ref,esc(ticketDate(f?.documentDate)),...details.map(v=>esc(v||'—')),esc(f?.currency||b.currency),
        invoiceNumber(f?f.amount-taxes:null),invoiceNumber(f?taxes:null),'<strong>'+invoiceNumber(f?.amount)+'</strong>',chip(status,status==='Reconciled'?'ready':'wait'),invoiceDelete(f,writable)];
      rows.push('<tr><th scope="row">'+(rows.length+1)+'</th>'+values.map(v=>'<td>'+v+'</td>').join('')+'</tr>');
    }
    return '<section class="panel fi-sheet">'+heading(type+' Invoice')+filter('ค้นหาลูกเรือ รอบงาน ผู้ให้บริการ หรือเลขเอกสาร')+
      '<div class="fi-grid stay-ledger"><table><thead><tr>'+headers.map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr></thead><tbody>'+
      (rows.join('')||'<tr><td colspan="'+headers.length+'">ไม่พบรายการ</td></tr>')+'</tbody></table></div></section>';
  }
  function serviceBill(id,ride=null){
    if(!canFinance()||!(editable()||financeEditor()))return;
    const b=ride||state().bookings.find(x=>x.id===id&&['Hotel','Transportation'].includes(x.type)&&x.status!=='Cancelled');
    if(!b||state().rotations.find(r=>r.id===b.rotationId)?.phase==='Closed')return;
    const f=ride?null:state().financial.find(x=>x.bookingId===id);
    const route=ride?field('date','Date',ride.date,'date','required')+field('time','เวลา',ride.time,'time')+
      select('provider','Provided by',['GAC','Sub'],ride.details.provider)+field('pickup','From',ride.details.pickup,'text','required')+
      field('destination','To',ride.details.destination,'text','required'):'';
    form={kind:'financial',item:{id:f?.id,rotationId:b.rotationId,bookingId:id,serviceInvoice:true,rideMid:ride?.movementId}};
    dialog.innerHTML='<form class="fc-invoice"><div class="fv-bar"><h2 id="fv-dialog-title">'+b.type+' Invoice</h2>'+button('ปิด','close-dialog')+'</div><p>'+esc(ride?person(movement(ride.movementId).personId)?.name+' · บันทึกแล้วจะเพิ่มเที่ยวรถพร้อม Invoice':serviceInfo(b))+'</p>'+
      '<fieldset class="fv-form">'+select('bookingType','Booking type',invoiceBookingTypes,f?.bookingType||b.details?.bookingType||'Crew change')+route+field('reference','Document No.',f?.reference||'','text','required')+field('documentDate','Document date',f?.documentDate||'','date','required')+
      field('vendor','Vendor',f?.vendor||b.vendor||b.details?.provider||'','text','required')+
      select('currency','Currency',['THB','USD','SGD','EUR','GBP'],f?.currency||b.currency)+
      field('amount','Amount',f||b.cost?currencyInput(((f?.amount??b.cost)-(f?.serviceTaxes??0))/100):'','number','required min="0" step="0.01"')+
      field('taxes','Taxes',currencyInput((f?.serviceTaxes??0)/100),'number','required min="0" step="0.01"')+
      field('total','Total','','text','readonly')+
      select('status','Status',['Pending','Reconciled'],f?.status||'Pending')+note('remarks','Remarks',f?.remarks||'')+'</fieldset>'+
      '<div role="alert" class="fv-notice fv-error"></div><button type="submit" class="primary">บันทึก Invoice</button></form>';
    const bill=dialog.querySelector('form'),el=bill.elements;
    if(ride){
      mountStayDates(bill,'Transportation');
      el.provider.onchange=()=>{if(['GAC','Sub',''].includes(el.vendor.value))el.vendor.value=el.provider.value;};
    }
    const update=()=>{
      try{el.total.value=invoiceNumber(minorUnits(el.amount.value)+minorUnits(el.taxes.value));}
      catch{el.total.value='—';}
    };
    bill.addEventListener('input',update);
    update();
    if(!dialog.open)dialog.showModal();
  }
  function selectServiceBill(type){
    if(!canFinance())return;
    const choices=state().bookings.filter(b=>b.rotationId===rotationId&&b.type===type&&b.status!=='Cancelled'&&(b.movementId===timeline.person||b.members?.includes(timeline.person)));
    if(!choices.length&&type==='Transportation'){
      const m=movement(timeline.person),r=rotation();
      if(!editable()||!m?.active||m.executed||!r||['Executed','Reconciliation','Closed'].includes(r.phase))return go('transportInvoices');
      const source=find('form[data-stay="Transportation"]');
      const v=source?Object.fromEntries(new FormData(source)):{};
      return serviceBill('',{rotationId,movementId:m.id,type,date:v.date||r.date,time:v.time||'',currency:'THB',
        details:{provider:v.provider||'GAC',pickup:v.pickup||'',destination:v.destination||''}});
    }
    if(!choices.length)return say('กรุณาเพิ่มบรรทัด '+type+' ก่อนบันทึก Invoice',true);
    if(!editable()||rotation().phase==='Closed')return go(type==='Hotel'?'hotelInvoices':'transportInvoices');
    if(choices.length===1)return serviceBill(choices[0].id);
    form=null;
    dialog.innerHTML='<div class="fv-bar"><h2 id="fv-dialog-title">เลือก '+type+' Invoice</h2>'+button('ปิด','close-dialog')+'</div><div class="stay-choices">'+choices.map((b,i)=>button((i+1)+'. '+serviceInfo(b),'stay-bill',b.id)).join('')+'</div>';
    dialog.showModal();
  }
  root.addEventListener('submit',async event=>{
    const f=event.target;
    if(f.dataset.medical){
      event.preventDefault();
      const m=movement(f.dataset.mid);
      if(!m||m.id!==timeline.person||m.rotationId!==rotationId||!editable()||!record.grant.medical||saving||m.direction!==state().policy.hiDirection)return;
      const v=Object.fromEntries(new FormData(f));
      if(f.dataset.medical==='visit'){
        const old=state().bookings.find(b=>b.id===f.dataset.id&&b.movementId===m.id&&b.type==='Medical');
        if(f.dataset.id&&!old)return;
        await command('booking',{id:old?.id,rotationId,movementId:m.id,type:'Medical',vendor:old?.vendor||hospital,
          date:v.date,time:v.time,status:v.status,remarks:v.remarks,details:{program:v.program,kor5:v.kor5},
          reference:old?.reference,contactId:old?.contactId,cost:old?.cost,currency:old?.currency,pic:old?.pic||record.login});
      }
      return;
    }
    if(!f.dataset.stay)return;
    event.preventDefault();
    if(!editable()||!f.isConnected)return;
    const type=f.dataset.stay,hotel=type==='Hotel';
    const v=Object.fromEntries(new FormData(f));
    const details=hotel?{bookingType:v.bookingType,checkIn:v.checkIn,checkOut:v.checkOut,inTime:v.inTime,outTime:v.outTime,dayUse:v.checkIn===v.checkOut}:{pickup:v.pickup.trim(),destination:v.destination.trim(),provider:v.provider};
    if(hotel&&v.checkIn===v.checkOut&&(!v.inTime||!v.outTime||v.outTime<=v.inTime))return say('กรุณาเลือกเวลา Check-out หลัง Check-in',true);
    if(hotel?!v.vendor.trim():!details.pickup||!details.destination)return say('กรุณากรอกข้อมูลให้ครบ',true);
    if(hotel&&v.checkOut<v.checkIn)return say('กรุณาตรวจสอบวัน Check-out',true);
    const key=timeline.person+':'+type;
    if(pendingStays.has(key))return;
    const input={rotationId,movementId:timeline.person,type,status:'Planned',pic:record.login,date:hotel?v.checkIn:v.date,time:hotel?'':v.time,vendor:hotel?v.vendor.trim():'',details};
    pendingStays.set(key,{input,draft:v});
    stayDrafts.delete(key);
    const editor=f.closest('details');
    editor.insertAdjacentHTML('beforebegin',stayRow(input,false,true));
    editor.hidden=true;
    if(hotel){
      const pickup=body.querySelector('form[data-stay="Transportation"] [name=pickup]');
      if(pickup&&!pickup.value&&movement(timeline.person)?.direction==='Inbound')pickup.value=input.vendor;
    }
    queueCheck(key,()=>({action:'booking',input}));
  });
  function invoicePage(){
    if(!canFinance())return '<section class="panel">ต้องมีสิทธิ์ Finance เพื่อดูตารางนี้</section>';
    const rows=flightInvoices(state()).filter(r=>r.b.id===invoiceEdit?.id||(!invoiceMonth||r.b.date.startsWith(invoiceMonth))&&(!invoiceType||r.line?.cue?.bookingType===invoiceType)&&
      (!statusFilter||r.status===statusFilter)&&r.search.includes(query.trim().toLowerCase()));
    const totals=invoiceTotals(rows).map(t=>`<div class="fi-total"><b>${esc(t.code)}</b> ยอดจอง <strong>${invoiceNumber(t.booked)}</strong>
      ยอดสุทธิ <strong>${invoiceNumber(t.invoiced)}</strong> ผลต่าง (${t.compared} รายการ) <strong>${invoiceNumber(t.compared?t.delta:null)}</strong></div>`).join('');
    const columns=['No.','Booking type','Document No.','Document Date','Passenger name','Flight details','Currency','Amount','Taxes','Total','Credit Note','ลบ'];
    return `<section class="panel fi-sheet">
      <div class="fv-bar"><h2>Travel Cue · Invoice</h2>${chip(rows.length+' การจอง')}</div>
      <div class="fv-filter">${field('fv-search','ค้นหา Ref, PNR, Invoice, ลูกเรือ หรือผู้ให้บริการ',query,'search')}
      ${select('fi-type','Booking type',{'':'ทั้งหมด',...Object.fromEntries(invoiceBookingTypes.map(t=>[t,t]))},invoiceType)}
      ${field('fi-month','เดือนเดินทาง',invoiceMonth,'month')}
      ${select('fv-filter','สถานะ',{'':'ทั้งหมด',...invoiceLabels},statusFilter)}
      ${button('ล้างตัวกรอง','fi-clear')}</div>
      ${invoiceEdit?'<small>ตรึงแถวที่กำลังแก้ไขไว้ในผลลัพธ์ · ยอดรวมใช้ข้อมูลที่บันทึกแล้ว</small>':''}
      ${totals}
      <div class="fi-grid" tabindex="0"><table aria-label="กระทบยอดเที่ยวบิน"><thead><tr>${columns.map(c=>'<th scope="col">'+c+'</th>').join('')}</tr></thead>
      <tbody>${rows.map(invoiceRow).join('')}</tbody></table></div>
      ${rows.length?'':'<p>ไม่พบรายการจองเที่ยวบิน</p>'}
      <small>คลิก Document No. เพื่อแก้ไข · Total = Amount + Taxes · ยอดสุทธิ = Total − Credit Note · ผลต่างเทียบยอดสุทธิกับยอดจองสกุลเดียวกัน · ไม่รวมรายการยกเลิก</small>
    </section>`;
  }
  function invoiceRow(row,index){
    const {b,line,passengers,delta,status,refs,pnrs}=row,c=line?.cue;
    const edit=invoiceEdit?.id===b.id&&writableInvoice(row)?invoiceEdit:null;
    const writable=writableInvoice(row);
    const variance=line&&delta===null?'ต่างสกุล':invoiceNumber(delta);
    const reference=line?.reference||'ลง Invoice';
    const passenger=c?.passenger||passengers.map(p=>p.name).join(', ')||'—';
    const flight=invoiceFlight(b,c?.flightDetails,invoiceTicket(b)?.ticketFields)||'—';
    const statusLabel=chip(invoiceLabels[status],status==='matched'?'ready':status==='variance'?'wait':'');
    const detail=edit?`<tr class="fi-review"><td colspan="12"><div>
        <span>ยอดจอง <b>${esc(b.currency)} ${invoiceNumber(b.cost)}</b></span>
        <span>ยอดสุทธิ <b>${esc(line.currency)} ${invoiceNumber(line.amount)}</b></span>
        <span>ผลต่าง <b>${variance}</b></span>
        <select aria-label="สถานะ Invoice" data-fi="status">${opts({Pending:'รอตรวจ',Reconciled:'กระทบยอดแล้ว'},edit.status)}</select>
        <input aria-label="หมายเหตุกระทบยอด" placeholder="หมายเหตุ / เหตุผลของผลต่าง" data-fi="remarks" maxlength="1000" value="${esc(edit.remarks)}">
        ${button('บันทึก','fi-save',b.id,true)+button('ยกเลิก','fi-cancel')}
      </div></td></tr>`:'';
    return `<tr class="${edit?'editing':''}">
      <th scope="row">${index+1}</th><td>${esc(c?.bookingType||'—')}<small>${statusLabel}</small></td>
      <td>${writable?button(reference,'cue',b.id):esc(line?.reference||'—')}
      ${writable&&line&&!edit?'<small>'+button('กระทบยอด','fi-edit',b.id)+'</small>':''}</td>
      <td>${esc(c?.documentDate||'—')}</td>
      <td>${esc(passenger)}<small>${esc(refs.join(', ')||b.number)}</small></td>
      <td>${esc(flight)}${pnrs.length?'<small>PNR '+esc(pnrs.join(', '))+'</small>':''}</td>
      <td>${esc(line?.currency||b.currency)}</td>
      <td class="num">${invoiceNumber(c?.fare)}</td>
      <td class="num">${invoiceNumber(c?.taxes)}</td>
      <td class="num"><b>${invoiceNumber(c?c.fare+c.taxes:line?.amount)}</b>
      ${c?.credit?'<small>สุทธิ <b>'+invoiceNumber(line.amount)+'</b></small>':''}
      ${status==='variance'?'<small class="fi-variance">ต่าง '+variance+'</small>':''}</td>
      <td class="num">${invoiceNumber(c?.credit)}</td><td>${invoiceDelete(line,writable&&!invoiceEdit)}</td></tr>${detail}`;
  }
  async function saveInvoice(id){
    const draft=invoiceEdit;
    if(!canFinance()||draft?.id!==id)return;
    const row=flightInvoices(state()).find(r=>r.b.id===id);
    if(!row||!writableInvoice(row)||draft.revision!==record.revision)return say('ข้อมูลเปลี่ยนแล้ว กรุณายกเลิกและเปิดรายการใหม่',true);
    const {line,b}=row;
    if(!draft.reference.trim()||!draft.amount.trim())return say('กรุณาระบุเลขและยอด Invoice',true);
    try{
      const amount=minorUnits(draft.amount.trim()),currency=line?.currency||b.currency;
      if(draft.status==='Reconciled'&&(currency!==b.currency||amount!==b.cost)&&!draft.remarks.trim())return say('กรุณาระบุเหตุผลของผลต่างในหมายเหตุ',true);
      if(await command('financial',{id:line?.id,bookingId:id,rotationId:b.rotationId,vendor:line?.vendor||b.vendor||'Travel Cue',
        reference:draft.reference.trim(),amount,currency,status:draft.status,remarks:draft.remarks})){
        invoiceEdit=null;renderBody();
      }
    }catch(error){say(error.message,true);}
  }
  function financePage() {
    if (!canFinance()) return '<section class="panel"><p>Financial access is required.</p></section>';
    return `<section class="panel">${heading('Financial reconciliation',editable()||financeEditor()?button('Add line','new-financial',rotationId,true):'')}${filter('Find vendor or reference',['Pending','Reconciled'])}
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
  function bookingDetailsFields(type,item) {
    const info=item.details||{};
    if(type==='Flight')return field('travelCue','Travel Cue Ref',info.travelCue)+field('pnr','PNR',info.pnr)+
      field('airline','Airline',info.airline)+field('flightNo','Flight number',info.flightNo)+
      field('origin','From airport',info.origin)+field('destination','To airport',info.destination)+field('arrivalTime','Arrival time',info.arrivalTime,'time');
    if(type==='Hotel')return select('bookingType','Booking type',invoiceBookingTypes,info.bookingType||state().financial.find(line=>item.id&&line.bookingId===item.id)?.bookingType||'Crew change')+field('checkIn','Check-in',info.checkIn,'date')+field('checkOut','Check-out',info.checkOut,'date')+
      field('inTime','Arrival',info.inTime,'time')+field('outTime','Departure',info.outTime,'time');
    if(type==='Training')return field('course','Course name',info.course);
    if(type==='Transportation')return select('provider','Provided by',['','GAC','Sub'],info.provider||'')+
      field('driver','Driver and phone',info.driver)+field('pickup','Pickup point',info.pickup)+field('destination','Destination',info.destination);
    return '';
  }
  const checklistEntry=(task={})=>`<div class="fv-check-entry">
    <label>รายการ<input name="checklist-title" data-task-id="${esc(task.id)}" value="${esc(task.title)}" maxlength="120" required></label>
    ${button('ลบ','remove-check-entry')}</div>`;
  const draftKey=item=>[item.rotationId,item.step,item.template,item.movementId,item.bookingId,item.hotelMonth||(item.template==='hotel-kantary'?state().rotations.find(r=>r.id===item.rotationId)?.date.slice(0,7):'')].join('|');
  const emailValues=values=>Object.fromEntries(['to','cc','bcc','subject','body'].map(key=>[key,String(values[key] || '')]));
  function manifestFor(id){
    const direction=movement(id)?.direction;
    if(direction===state().policy.hiDirection)return 'hi-leaving';
    if(direction===state().policy.hoDirection)return 'ho-joining';
  }
  function quoteRows(item){
    const selected=item.draft.quoteRows||[];
    return quoteChoices(state(),item.rotationId,item.movementId).map(row=>{
      const old=selected.find(v=>v.movementId===row.movementId&&v.bookingId===row.bookingId);
      return {...row,selected:!!old||!!row.picked&&!item.draft.pickerReviewed,option:old?.version===row.version?old.option:row.option};
    });
  }
  function quoteChanged(item){
    if(item.template!=='flight-request'||!item.draft.quoteRows?.length)return false;
    const rows=quoteRows(item);
    return !item.draft.pickerReviewed&&rows.some(row=>row.picked&&!item.draft.quoteRows.some(old=>old.movementId===row.movementId))||
      item.draft.quoteRows.some(old=>!rows.some(row=>row.movementId===old.movementId&&row.bookingId===old.bookingId&&row.version===old.version));
  }
  function quotePicker(item){
    const rows=quoteRows(item);
    const count=new Set(rows.filter(x=>x.selected).map(x=>x.movementId)).size;
    return '<details class="fv-quote"><summary>เลือกผู้โดยสารและเที่ยวบินในรอบนี้ · '+count+' คน</summary>'+
      '<div class="fv-quote-list">'+rows.map((x,i)=>{
        const name=x.name+' · '+(x.direction===state().policy.hoDirection?'HO':'HI');
        return '<div><label><input type="checkbox" data-quote="'+i+'" '+(x.selected?'checked':'')+'>'+esc(name)+'</label>'+
          '<input type="text" data-option="'+i+'" aria-label="'+esc('เที่ยวบิน '+name)+'" value="'+esc(x.option)+'" maxlength="2000" placeholder="MON 21 DEC FD3523 BFV DMK 0830 0925 // …"></div>';
      }).join('')+'</div><div class="fv-bar"><small>คั่นเที่ยวบินสำรองด้วย // · ตรวจคำนำหน้าชื่อในอีเมล</small>'+button('อัปเดตรายชื่อในอีเมล','quote-apply','',true)+'</div></details>';
  }
  function applyQuote(){
    if(composer?.template!=='flight-request')return;
    const rows=quoteRows(composer);
    const chosen=rows.flatMap((r,i)=>find('[data-quote="'+i+'"]').checked?
      [{...r,option:find('[data-option="'+i+'"]').value.trim().toUpperCase()}]:[]);
    if(!chosen.length)return say('เลือกผู้โดยสารอย่างน้อย 1 คน',true);
    const draft=composer.draft;
    const old=quoteBody(rows.filter(r=>r.selected));
    const next=quoteBody(chosen);
    if(draft.body.includes(old))draft.body=draft.body.replace(old,()=>next);
    else if(window.confirm('ข้อความมีการแก้ไข ต้องการสร้างเนื้อหาอีเมลใหม่จากรายชื่อที่เลือกหรือไม่?'))draft.body=next;
    else return;
    draft.quoteRows=chosen.map(({movementId,bookingId,option,version})=>({movementId,bookingId,option,version}));
    draft.pickerReviewed=true;
    emailEdits.set(draftKey(composer),{...draft});
    renderBody();
  }
  function monthlyHotel(month,phones={},previous=''){
    const profile=state().hotelProfiles?.[0]?.profiles?.kantary;
    const recipients=state().kantaryRecipients||profile;
    const rows=kantaryRows(state(),month,phones,previous);
    const draft=hotelDraft({key:'kantary',month,monthly:rows,profiles:{kantary:{to:recipients?.to,cc:recipients?.cc}}});
    return {draft,count:rows.length-1,missing:rows.slice(1).filter(row=>!row[2]).length};
  }
  async function fillKantaryPhones(item,month){
    const before=item.draft.body;
    let phones={};
    try{phones=(await api('fvsb.kantary',{id:month})).phones||{};}catch{}
    if(composer!==item)return;
    item.loadingHotel=false;
    if(item.draft.body===before&&!item.editText){
      const full=monthlyHotel(month,phones,before);
      item.draft.body=full.draft.body;
      item.missing=full.missing;
      if(emailEdits.has(draftKey(item)))emailEdits.set(draftKey(item),{...item.draft});
    }
    renderBody();
  }
  function kantaryNotice(item){
    const start=item.hotelMonth+'-01';
    const schedule=state().schedule?.archivedMonths?.[item.hotelMonth]||state().schedule;
    const {options}=kantaryMonths(state().schedule,item.r.date,today,item.hotelMonth);
    const picker=select('kantaryMonth','เดือนที่จอง',options,item.hotelMonth);
    const note=!item.roomCount?'ไม่มีรายชื่อ HO สำหรับ Kantary เดือนนี้':!item.draft.to||!item.draft.cc?'ยังไม่ได้ตั้งค่าผู้รับ Kantary':item.loadingHotel?'กำลังตรวจเบอร์โทร…':item.missing?'ขาดเบอร์โทร '+item.missing+' ราย':'';
    return '<div class="fv-hotel-bar fv-kantary-month">'+picker+'<span title="'+esc(schedule?.source||'')+'">HO '+item.roomCount+' ราย · Planner '+esc(schedule?.revision||'')+
      ' · ส่ง '+showDate(plus(start,-7))+' – '+showDate(plus(start,-1))+(note?' · '+note:'')+'</span>'+
      button('ดึงรายชื่อล่าสุด','kantary-refresh')+'</div>';
  }
  function openEmail(r,step,template,movementId='',selectFlight,fresh=false,requestedMonth) {
    if (!editable() || !emailTemplatesByStep[step]) return;
    const medical=template==='medical';
    if(medical&&!record.grant.medical)return;
    const flightMail=id=>emailTemplates[id]?.role==='flight';
    const recommended=emailTemplatesByStep[step].filter(id=>{
      if(medical||id==='medical')return medical&&id==='medical';
      if(step===0)return isCrewManifest(id)===isCrewManifest(template);
      if(isHotel(id)||isHotel(template))return isHotel(id)&&isHotel(template);
      if(step===4||step===3)return flightMail(id)===flightMail(template);
      return true;
    });
    template=template || recommended[0];
    const joining=isCrewManifest(template);
    const available=state().movements.filter(m=>m.rotationId===r.id && m.active);
    const hotel=isHotel(template);
    const hotelId=template.startsWith('hotel-')?template.slice(6):'';
    const matches=m=>medical?m.direction===state().policy.hiDirection:joining?m.direction===manifestDirection(state().policy,template):hotelId==='kantary'?m.direction===state().policy.hoDirection&&person(m.personId)?.classification==='Crew':!hotelId||(!m.noHotel&&m.direction===state().policy.hiDirection);
    const crew=available.find(m=>m.id===movementId&&matches(m));
    const monthlyTemplate=hotelId==='kantary'||template==='hotel'&&person(crew?.personId)?.classification==='Crew'&&crew?.direction===state().policy.hoDirection;
    const hotelMonth=hotel?kantaryMonths(state().schedule,r.date,today,requestedMonth).selected:'';
    const drafts=(state().emailDrafts || []).filter(d=>d.rotationId===r.id && d.step===step && d.template===template&&
      (!monthlyTemplate&&!d.hotelMonth||(d.hotelMonth||r.date.slice(0,7))===hotelMonth));
    const saved=!fresh&&drafts.find(d=>(!medical||selectFlight!==undefined)&&(!d.isReply||selectFlight!==undefined)&&d.movementId===(crew?.id || '')&&(selectFlight===undefined||d.bookingId===selectFlight));
    const flights=joining||(monthlyTemplate&&!r.date.startsWith(hotelMonth))||['transportation','vessel-brief','followup'].includes(template)&&!selectFlight?[]:state().bookings.filter(b=>b.rotationId===r.id && (b.movementId===(crew?.id || '')||b.members?.includes(crew?.id)) && b.type===(medical?'Medical':hotel?'Hotel':'Flight') && b.status!=='Cancelled'&&(!hotelId||hotelKey(b.vendor)===hotelId));
    const flight=flights.find(b=>b.id===(selectFlight ?? saved?.bookingId)) ||
      (selectFlight===undefined && !saved && flights.length===1?flights[0]:null);
    const kantary=monthlyTemplate||template==='hotel'&&hotelKey(flight?.vendor)==='kantary';
    const hotelKeyId=hotelId||hotelKey(flight?.vendor);
    const outboundHotel=hotel&&!kantary&&['sindhorn','park','western'].includes(hotelKeyId)?hotelKeyId:'';
    const scope={rotationId:r.id,step,template,movementId:crew?.id || '',bookingId:flight?.id || '',...(kantary?{hotelMonth}:{})};
    const existing=saved||(!fresh&&medical&&flight&&drafts.find(d=>!d.isReply&&d.movementId===crew?.id&&d.bookingId===flight.id&&d.bookingVersion===flight.version));
    let draft=(!fresh&&emailEdits.get(draftKey(scope))) || (existing?.bookingId===scope.bookingId?existing:null) ||
      composeRotationEmail({mailSettings:state(),rotationId:r.id,template,rotationDate:r.date,movement:crew,person:person(crew?.personId),flight,contacts:state().contacts,
        roster:template==='vessel-brief'||template==='rotation-plan'?available.map(m=>({name:person(m.personId)?.name,position:person(m.personId)?.position,direction:m.direction,
          flights:state().bookings.filter(b=>(b.movementId===m.id||b.members?.includes(m.id)) && b.type==='Flight' && ['Confirmed','Completed'].includes(b.status))})):[]});
    const personal=joining&&!fresh&&(state().mailTemplates||[]).find(t=>t.template===template);
    if(joining&&!saved&&(fresh||!emailEdits.has(draftKey(scope))))draft=joiningDraft(r.date,person(crew?.personId),personal||{},template);
    const monthlyMail=kantary?monthlyHotel(hotelMonth,{},saved?.body):null;
    const restoreEdit=!fresh&&emailEdits.has(draftKey(scope));
    if(kantary){
      if(!restoreEdit)draft={...draft,...monthlyMail.draft};
    }else if(hotel&&(!saved||outboundHotel)&&!restoreEdit){
      const guest=person(crew?.personId);

      const key=hotelId||hotelKey(flight?.vendor);
      const related=state().bookings.filter(b=>crew&&b.rotationId===r.id&&(b.movementId===crew.id||b.members?.includes(crew.id))&&['Confirmed','Completed'].includes(b.status));
      const link=(type,on)=>{const list=related.filter(b=>b.type===type&&b.date===on);return list.length===1?list[0]:null;};
      const hotelContact=state().contacts.find(c=>c.id===flight?.contactId)||state().contacts.find(c=>flight?.vendor&&c.organization===flight.vendor);
      const profiles=outboundHotel&&state()[outboundHotel+'Profile']||state().hotelProfiles?.[0]?.profiles;
      if(key||flight){
        const generated=hotelDraft({booking:flight,guest,
        contact:hotelContact,policy:crew?mealPolicy(state().policy,crew,guest):null,profiles,key,
        flight:link('Flight',flight?.details?.checkOut),transfer:link('Transportation',flight?.details?.checkOut)});
        draft={...draft,...generated,...(outboundHotel&&saved?.body&&saved.bookingId===scope.bookingId?{body:saved.body}:{})};
      }
    }
    if(template==='flight-request'){
      if(fresh||(!emailEdits.has(draftKey(scope))&&saved?.bookingId!==scope.bookingId)){
        const availableQuotes=quoteChoices(state(),r.id,crew?.id);
        const picked=availableQuotes.filter(x=>x.picked);
        const selected=picked.length?picked:availableQuotes.filter(x=>flight?x.bookingId===flight.id:x.movementId===crew?.id);
        draft={...draft,
          body:quoteBody(selected),quoteRows:selected.map(({movementId,bookingId,option,version})=>({movementId,bookingId,option,version}))};
      }
    }
    if(emailTemplates[template]?.role==='flight'){
      if(!draft.isReply){
        const headers=flightHeaders(state(),r.date,r.id);
        draft={...draft,...(!fresh&&emailEdits.has(draftKey(scope))?{subject:headers.subject}:headers)};
      }
    }else if(!medical&&!kantary&&!outboundHotel&&!draft.isReply)draft={...draft,cc:withDefaultCc(state().defaultCc,draft.cc)};
    if(fresh)emailEdits.set(draftKey(scope),{...draft});
    const previous=(state().mailHistory||[]).filter(d=>draftKey(d)===draftKey(scope));
    lastSelection.set(r.id+'|'+step,scope);
    if(view!=='rotation'||rotationId!==r.id)openDay(r.date);
    if(dialog.open)dialog.close();
    Object.assign(timeline,{rotation:r.id,step:joining?notifyCrew:step,page:0,...(crew?{person:crew.id}:{})});
    composer={...scope,outboundHotel,draft:{...draft},flights,r,recommended,previous,changed:!!(saved&&flight&&(saved.bookingVersion||0)!==(flight.version||0))};
    if(kantary){
      Object.assign(composer,{hotelMonth,roomCount:monthlyMail.count,missing:monthlyMail.missing});
      if(!restoreEdit&&monthlyMail.missing&&record.grant.personal){
        composer.loadingHotel=true;
        void fillKantaryPhones(composer,hotelMonth);
      }
    }
    if(medical&&crew&&record.grant.personal&&!restoreEdit&&!existing){
      composer.loadingGuest=true;
      void resolveMedicalCc(composer);
    }
    if(outboundHotel&&crew&&record.grant.personal&&!restoreEdit){
      composer.loadingGuest=true;
      void resolveHotelGuest(composer,person(crew.personId));
    }
    if(joining){
      composer.source=personal?.id||'';
      composer.draft.to='';
      composer.lookup=crew?"กำลังตรวจ Crew's details…":'เลือกลูกเรือตามประเภทที่เลือก';
      if(crew)void resolveJoining(composer);
    }
    renderBody();
    find('.fv-round-title')?.scrollIntoView({block:'nearest'});
  }
  async function resolveMedicalCc(item){
    const before=item.draft.cc;
    let email;
    try{({email}=await api('fvsb.joining',{id:item.movementId,template:'hi-leaving'}));}catch{}
    if(composer!==item)return;
    item.loadingGuest=false;
    if(email&&item.draft.cc===before){
      item.draft.cc=before+'; '+email;
      const field=find('.fv-letter [name=cc]');
      if(field)field.value=item.draft.cc;
      if(emailEdits.has(draftKey(item)))emailEdits.set(draftKey(item),{...item.draft});
    }
    const hint=find('[data-med-cc]');
    if(hint)hint.textContent=email?'ตรวจสอบ Cc ลูกเรือก่อนส่ง':'ไม่พบอีเมลลูกเรือ กรุณาเพิ่มใน Cc';
  }
  async function resolveHotelGuest(item,guest){
    const before=item.draft.cc;
    let email;
    try{({email}=await api('fvsb.joining',{id:item.movementId,template:'hi-leaving'}));}catch{}
    if(composer!==item)return;
    item.loadingGuest=false;
    if(email&&before===item.draft.cc){
      const profiles=state()[item.outboundHotel+'Profile']||state().hotelProfiles?.[0]?.profiles;
      item.draft.cc=hotelDraft({key:item.outboundHotel,guest:{...guest,email},profiles}).cc;
      const cc=find('.fv-letter [name=cc]');
      if(cc)cc.value=item.draft.cc;
      if(emailEdits.has(draftKey(item)))emailEdits.set(draftKey(item),{...item.draft});
    }
    const hint=find('[data-hotel-guest-status]');
    if(hint)hint.textContent=email?"Cc จาก Crew’s details":'กรุณาตรวจสอบ Cc ของผู้เข้าพักก่อนส่ง';
  }
  async function resolveJoining(item){
    let address='',message='';
    try {
      const result=await api('fvsb.joining',{id:item.movementId,template:item.template});
      if(!result.email)throw Error("ไม่พบ EMAIL ใน Crew's details");
      address=result.email;
    }catch(error){message=error.message;}
    if(composer!==item)return;
    item.draft.to=address;
    item.lookup=message;
    const input=find('.fv-letter [name=to]'),status=find('[data-joining-status]');
    if(input)input.value=address;
    if(status)status.textContent=message||"To จาก Crew's details";
  }
  function composePanel(item,g){
    const joining=isCrewManifest(item.template);
    const hotel=isHotel(item.template);
    const hotelId=item.template.startsWith('hotel-')?item.template.slice(6):'';
    const medical=item.template==='medical';
    const d=item.draft, required=medical?Object.keys(medicalFiles):emailTemplates[item.template].files||[];
    const files=mailFiles.get(draftKey(item))||{};
    const crew=state().movements.filter(m=>m.rotationId===item.rotationId&&m.active&&(!medical||m.direction===state().policy.hiDirection)&&(!joining||m.direction===manifestDirection(state().policy,item.template))&&(!hotelId||(hotelId==='kantary'?m.direction===state().policy.hoDirection&&person(m.personId)?.classification==='Crew':!m.noHotel&&m.direction===state().policy.hiDirection)));
    const templates=(state().mailTemplates||[]).filter(t=>t.template===item.template);
    const tools=[['B','**','ตัวหนา'],['I','__','ตัวเอียง'],['U','~~','ขีดเส้นใต้'],['• ≡','list','รายการ'],['1 ≡','number','ลำดับเลข'],['Tₓ','clear','ล้างรูปแบบ'],['↶','undo','ย้อนกลับ'],['↷','redo','ทำซ้ำ']];
    const input=(key,label,extra='')=>(joining||state().defaultCc)&&key==='cc'
      ?`<div class="fv-address fv-cc"><label for="fv-letter-cc">Cc</label><textarea rows="2" class="fv-cc-list" id="fv-letter-cc" name="cc" maxlength="2000">${esc(d.cc)}</textarea></div>`
      :`<div class="fv-address fv-${key}" ${key==='bcc'&&!d.bcc?'hidden':''}><label for="fv-letter-${key}">${label}</label><input id="fv-letter-${key}" name="${key}" ${joining&&key==='to'?'readonly':''} value="${esc(d[key])}" maxlength="${key==='subject'?200:2000}">${extra}</div>`;
    return `<form class="panel fv-letter">
      <div class="fv-bar fv-letter-title"><h2>${mailIcon} ${g.number??item.step+1}. ${esc(g.short)}</h2><div class="fv-actions"><small data-mail-state>${emailEdits.has(draftKey(item))?'ยังไม่บันทึก':d.updatedAt?'บันทึกแล้ว':'ร่างใหม่'}</small>${button('กลับ','fs-back')}${medical?'':button('บันทึกแม่แบบ','save-template')}</div></div>
      <div class="fv-letter-choices">
      ${select('emailTemplate','แม่แบบอีเมล',Object.fromEntries(item.recommended.map(id=>[id,emailTemplates[id].label])),item.template)}
      ${select('emailMovement','ลูกเรือ / Crew',{'':medical?'เลือกลูกเรือ HI':joining?'เลือกลูกเรือตามประเภทที่เลือก':hotelId==='kantary'?'HO ทั้งเดือน':hotelId?'เลือกลูกเรือ HI':'ทั้งรอบ',...Object.fromEntries(crew.map(m=>[m.id,person(m.personId)?.name+' · '+(m.direction===state().policy.hoDirection?'HO':'HI')]))},item.movementId)}
      ${medical?'':select('source','ใช้ข้อความจาก',{'':'HarborFlow',...Object.fromEntries(templates.map(t=>[t.id,t.subject]))},item.source)}
      ${item.flights.length?select('emailBooking',medical?'นัดตรวจสุขภาพ':hotel?'โรงแรม':'เที่ยวบิน',emptyOption(Object.fromEntries(item.flights.map(b=>[b.id,[b.date,b.vendor,b.details?.flightNo,b.time,b.status].filter(Boolean).join(' · ')])),'ไม่เลือกการจอง'),item.bookingId):''}</div>
      ${item.template==='flight-request'?quotePicker(item)+(!d.to||!d.cc?'<div class="fv-hotel-bar">กรอก To และ Cc ให้ครบ แล้วกดบันทึกแม่แบบเพื่อใช้ผู้รับเดิมครั้งถัดไป</div>':''):''}
      ${medical?`<div class="fv-hotel-bar"><label>${templates.length?'เปลี่ยนข้อมูล Medical':'นำเข้าข้อมูล Medical'}<input type="file" name="medicalProfile" accept=".json"></label><span data-med-cc>${item.loadingGuest?'กำลังตรวจ Cc ลูกเรือ…':'ตรวจสอบ Cc ลูกเรือและแนบ PDF ทั้ง 3 รายการ'}</span>
        ${check('medicalResend','RESEND - might be duplicated',d.subject.endsWith(medicalResend))}
        ${button(item.editText?'ดูตัวอย่าง':'แก้ไขข้อความ','hotel-text')}</div>`:''}
      ${joining?`<div class="fv-hotel-bar"><span role="status" data-joining-status>${esc(item.lookup||"To จาก Crew's details")}</span>
        <label ${state().defaultCc?"hidden":""}>นำเข้า Cc ส่วนตัว<input type="file" name="joiningCc" accept=".json"></label>
        ${button(item.editText?'ดูตัวอย่าง':'แก้ไขข้อความ','hotel-text')}</div>`:''}
      ${hotel?`<div class="fv-hotel-bar"><span>${hotelLabels[hotelId]||'ใช้โรงแรมจากรายการจอง'}</span>
        <label>${state().hotelProfiles?.length?'แก้ไขข้อมูลโรงแรม':'นำเข้าผู้รับและข้อมูลออกบิล'}<input type="file" name="hotelProfiles" accept=".json"></label>
        ${button(item.editText?'ดูตัวอย่าง':'แก้ไขข้อความ','hotel-text')}</div>`:''}
      ${item.outboundHotel?'<small class="fv-hotel-bar" data-hotel-guest-status>'+(item.loadingGuest?'กำลังตรวจสอบ Cc…':'กรุณาตรวจสอบ Cc ของผู้เข้าพักก่อนส่ง')+'</small>':''}
      ${item.hotelMonth?kantaryNotice(item):''}
      ${item.changed||quoteChanged(item)?chip('การจองเปลี่ยนแล้ว กรุณาทบทวนร่างเดิม','wait'):''}
      ${input('to','To',button('Contacts','contacts-picker')+button('Bcc','bcc'))}${input('cc','Cc')}${input('bcc','Bcc')}${input('subject','Subject')}
      <div class="fv-mail-tools">${tools.map(([label,id,title])=>`<button type="button" title="${title}" aria-label="${title}" data-fv="format" data-id="${id}">${label}</button>`).join('')}
      ${record.grant.personal?(required.length?required:['attachment']).map(key=>`<label>＋ ${medical?medicalFiles[key]:key==='manifest'?'Manifest':key==='ticket'?'E-ticket':'Attach file'}<input name="${key}" type="file" accept="${key==='manifest'?'.pdf,.xlsx':'.pdf'}"></label>`).join(''):required.length?'<small>ต้องมีสิทธิ์ Personal documents เพื่อแนบไฟล์</small>':''}
      <details class="fv-more"><summary aria-label="ติดตามและประวัติ">•••</summary><div>
      ${select('mailStatus','สถานะ',['Draft','Waiting for Reply','Confirmed'],d.mailStatus)}
      ${field('followUp','ติดตาม',d.followUp,'date')}${check('sent','ส่งแล้วใน Outlook · ล็อกเลขรอบ',d.sent)}
      ${item.previous.slice().reverse().map(h=>'<details><summary>'+esc((h.sentAt||h.updatedAt)+' · '+(h.mailStatus||'Draft'))+'</summary><pre>'+esc([h.to,h.cc,h.subject,h.body].join('\n'))+'</pre></details>').join('')}</div></details></div>
      ${(medical||hotel||joining)&&!item.editText?`<div class="fv-hotel-body ${joining?'fv-joining-body':''}" tabindex="0">${mailMarkup(d.body)}</div>`:`<textarea aria-label="Body" name="body" maxlength="12000">${esc(d.body)}</textarea>`}
      <div class="fv-bar fv-letter-bottom"><small>${Object.keys(files).length} attachments · ${esc(person(movement(item.movementId)?.personId)?.name||'ทั้งรอบ')} ${Object.entries(files).map(([key,file])=>button(file.name+' ×','remove-file',key)).join('')}</small>
      <div class="fv-actions">${button('Save draft','save-letter')}${button('ตรวจสอบอีเมล →','review-letter','',true)}</div></div>
    </form>`;
  }
  const mailMarkup=text=>composer?.template==='medical'?medicalHtml(text):formattedBody(text).split('<body>')[1].split('</body>')[0];
  function smartMailLink({to='',cc='',subject=''},outlook=false,body=''){
    const list=value=>value.split(';').map(a=>encodeURIComponent(a).replace(/%40/g,'@')).join(',');
    const query=[cc&&'cc='+list(cc),subject&&'subject='+encodeURIComponent(subject)].filter(Boolean);
    if(body)query.push('body='+encodeURIComponent(body.replace(/\r\n?|\n/g,'\r\n')));
    if(outlook&&to)query.unshift('to='+list(to));
    const link=(outlook?'ms-outlook://compose':'mailto:'+list(to))+(query.length?'?'+query.join('&'):'');
    return link.length<=1800?link:'';
  }
  function smartPanel(fields,files,template,body){
    // iPadOS Safari can present a desktop Mac user agent.
    const outlook=/iPad|iPhone|iPod/i.test(navigator.userAgent)||(/Macintosh|MacIntel/.test(navigator.userAgent+' '+navigator.platform)&&navigator.maxTouchPoints>1);
    // Check the encoded app link independently of Outlook Web's nested URL.
    const formatted=template==='medical'||isHotel(template)||isCrewManifest(template)||/\t|\*\*|__|~~/.test(body);
    const autoLink=body&&!formatted?smartMailLink(fields,outlook,body):'';
    const link=autoLink||smartMailLink(fields,outlook);
    const app=outlook?'Outlook':'แอปอีเมล';
    const count=Object.keys(files).length;
    return '<section style="padding:12px;border:1px solid #829ba866;border-radius:12px;display:grid;gap:8px">'+
      '<b>Smart Share</b><span>'+(autoLink?'กรอกเนื้อหาอัตโนมัติ • ตรวจข้อความในร่างก่อนส่ง ไม่ต้องวางซ้ำ':outlook?'แตะเปิด Outlook แล้ววางเนื้อหาในร่างหนึ่งครั้ง หากแอปไม่เปิด ให้เลือกเปิด Outlook บนเว็บด้านล่าง':'ตั้ง Outlook เป็นแอปอีเมลเริ่มต้น แล้วกดเปิดร่างและวางเนื้อหาใน Outlook หนึ่งครั้ง')+'</span>'+
      (fields.bcc?'<strong>กรอก Bcc เองในแอปก่อนส่ง</strong>':'')+
      (count?'<strong>แนบไฟล์เอง '+count+' รายการใน Outlook</strong>':'')+
      (link?'<div class="fv-actions">'+button('Smart Share · เปิด '+app,'smart-share','',true)+
        '<a class="fv-open-outlook" data-native-mail '+(autoLink?'data-auto-body ':'')+'href="'+esc(link)+'" hidden>เปิด '+app+' อีกครั้ง</a></div>':
        '<strong>รายชื่อหรือหัวข้อยาวเกินไป กรุณาคัดลอกแต่ละช่อง หรือใช้ร่าง .eml</strong>')+
      '<small data-smart-status role="status">ตรวจ To, Cc และหัวข้อก่อนส่ง'+(autoLink?' • ลิงก์เปิดร่างมีข้อความอีเมลด้วย':'')+'</small></section>';
  }
  async function smartShare(target){
    const link=dialog.querySelector('[data-native-mail]');
    const status=dialog.querySelector('[data-smart-status]');
    const body=dialog.querySelector('[data-web-body]');
    if(!composer||!link||!status||!body||target.disabled)return;
    if(link.hasAttribute('data-auto-body')){
      link.hidden=false;
      status.textContent='หากเนื้อหาไม่ขึ้น ให้กดคัดลอกเนื้อหาด้านล่างแล้ววางในร่าง';
      link.click();
      return;
    }
    target.disabled=true;
    try{
      const rich=!!(navigator.clipboard?.write&&window.ClipboardItem);
      if(rich)await writeRichMail(body);
      else await navigator.clipboard.writeText(body.innerText);
      if(!dialog.open||!link.isConnected)return;
      status.textContent=rich?'คัดลอกแล้ว • แตะวางในช่องข้อความ หากแอปไม่เปิด ให้กดลิงก์เปิดอีกครั้ง':'คัดลอกได้เฉพาะข้อความธรรมดา หากต้องการตาราง ให้ใช้ร่าง .eml';
      link.hidden=false;
      if(rich)link.click();
    }catch{
      if(!link.isConnected)return;
      link.hidden=false;
      const range=document.createRange();
      range.selectNodeContents(body);
      const selection=window.getSelection();
      selection.removeAllRanges();selection.addRange(range);
      status.textContent='กรุณาคัดลอกข้อความที่เลือกไว้ แล้วแตะลิงก์เปิดร่างอีกครั้ง';
    }finally{target.disabled=false;}
  }
  function writeRichMail(body){
    return navigator.clipboard.write([new ClipboardItem({
      'text/html':new Blob([body.innerHTML],{type:'text/html'}),
      'text/plain':new Blob([body.innerText],{type:'text/plain'})
    })]);
  }
  async function shareMailFiles(){
    if(!composer||!navigator.share)return;
    const files=Object.values(mailFiles.get(draftKey(composer))||{});
    const status=dialog.querySelector('[data-smart-status]');
    const data={title:composer.draft.subject,text:dialog.querySelector('[data-web-body]').innerText};
    if(files.length)data.files=files;
    try{
      if(navigator.canShare&&!navigator.canShare(data))throw Error();
      await navigator.share(data);
    }catch(error){
      if(error.name!=='AbortError')status.textContent='อุปกรณ์แชร์ชุดนี้ไม่ได้ ลองใช้ Smart Share หรือดาวน์โหลด .eml';
    }
  }
  function showReview(d){
    let web;
    try {web=outlookWebDraft(composer.template,d);}
    catch(error){say(error.message,true);return;}
    const files=mailFiles.get(draftKey(composer))||{};
    const missing=(composer.template==='medical'?Object.keys(medicalFiles):emailTemplates[composer.template]?.files||[]).filter(role=>!files[role]);
    const row=(key,label,text)=>'<div class="fv-bar"><span><b>'+label+'</b>　'+esc(text)+'</span>'+
      (text?button(key==='cc'?'คัดลอก Cc':'คัดลอก','copy-web-mail',key):'')+'</div>';
    const hints=[
      web.manualHeaders?'Outlook Web · รายชื่อยาวเกินลิงก์ กรุณาคัดลอกผู้รับและหัวข้อไปวางเอง':'',
      web.fields.bcc?'กรุณาคัดลอก Bcc ไปวางใน Outlook เอง':'',
      web.paste?'Outlook Web · กดคัดลอกเนื้อหา แล้ววางใน Outlook เพื่อคงรูปแบบและตาราง':'',
      missing.length?'ยังขาดไฟล์ '+missing.map(k=>medicalFiles[k]|| (k==='ticket'?'E-ticket':'Manifest')).join(', '):'',
      Object.keys(files).length?'แนบไฟล์ใน Outlook อีกครั้งก่อนส่ง • '+Object.values(files).map(f=>f.name).join(' · '):''
    ].filter(Boolean);
    mailDialog('ตรวจสอบอีเมล',row('to','To',d.to)+row('cc','Cc',web.fields.cc?.replaceAll(';','; ')||'')+
      (d.bcc?row('bcc','Bcc',d.bcc):'')+row('subject','Subject',d.subject)+
      smartPanel(web.fields,files,composer.template,d.body)+
      '<div class="fv-review" data-web-body>'+mailMarkup(d.body)+'</div>'+
      hints.map(h=>'<strong>'+esc(h)+'</strong>').join('')+
      '<small>ตรวจบัญชีผู้ส่งและผู้รับใน Outlook แล้วกดส่งที่นั่น การเปิดร่างจะไม่เปลี่ยนสถานะงาน</small>'+
      '<div class="fv-actions">'+button('คัดลอกเนื้อหา','copy-web-mail','body')+
      '<a class="fv-open-outlook" href="'+esc(web.url)+'" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">เปิด Outlook บนเว็บ ↗</a></div>'+
      '<details><summary>ตัวเลือกเพิ่มเติม</summary><p>ลิงก์อาจมีผู้รับ หัวข้อ และข้อความสั้นในประวัติเบราว์เซอร์</p>'+
      (navigator.share?'<p>เมนูแชร์ของอุปกรณ์ส่งข้อความธรรมดาและไฟล์ที่เลือก โดยไม่กรอกผู้รับและไม่รักษาตาราง</p>'+button('แชร์ข้อความและไฟล์…','native-mail-share'):'')+
      '<a target="_blank" rel="noopener noreferrer" href="https://outlook.office.com/mail/deeplink/compose">เปิดร่างเปล่า</a> '+button('ดาวน์โหลดร่าง .eml','download-draft')+'</details>');
  }
  async function copyWebMail(target){
    if(!composer)return;
    const key=target.dataset.id;
    const notice=dialog.querySelector('[role=alert]');
    const body=dialog.querySelector('[data-web-body]');
    const value=key==='body'?body.innerText:key==='cc'?target.previousElementSibling.lastChild.textContent.trim():composer.draft[key];
    try{
      if(key==='body'&&navigator.clipboard?.write&&window.ClipboardItem){
        await writeRichMail(body);
      }else await navigator.clipboard.writeText(value);
      notice.textContent='';
      target.textContent='คัดลอกแล้ว ✓';
      setTimeout(()=>{target.textContent=key==='body'?'คัดลอกเนื้อหา':key==='cc'?'คัดลอก Cc':'คัดลอก';},1800);
    }catch{
      const selection=window.getSelection();
      const range=document.createRange();
      const node=key==='body'?body:target.previousElementSibling.lastChild;
      range.selectNodeContents(node);
      selection.removeAllRanges();selection.addRange(range);
      notice.textContent='เลือกข้อความไว้แล้ว กรุณากดคัดลอกบนอุปกรณ์';
    }
  }

  function mailDialog(title,content){
    form=null;
    dialog.innerHTML='<div class="fv-bar"><h2 id="fv-dialog-title">'+esc(title)+'</h2>'+button('ปิด','close-dialog')+'</div><div class="fv-mail-list">'+content+'</div><p role="alert" class="fv-error"></p>';
    dialog.showModal();
  }
  body.addEventListener('input',event=>{
    const el=event.target;
    if(el.closest('.fv-quote')){
      if(el.dataset.option!=null)find('[data-quote="'+el.dataset.option+'"]').checked=true;
      el.closest('.fv-quote').dataset.dirty='true';
      find('[data-mail-state]').textContent='กดอัปเดตรายชื่อในอีเมล';
      return;
    }
    if(!composer||!el.closest('.fv-letter')||!['to','cc','bcc','subject','body','mailStatus','followUp','sent'].includes(el.name))return;
    composer.draft[el.name]=el.type==='checkbox'?el.checked:el.value;
    emailEdits.set(draftKey(composer),{...composer.draft});
    find('[data-mail-state]').textContent='ยังไม่บันทึก';
  });
  body.addEventListener('submit',e=>e.preventDefault());
  function formFields(kind,item={}) {
    switch(kind) {
      case 'flow': {
        const steps=flowForRotation(item);
        const initial=timeline.step===notifyCrew?0:timeline.step??rotationTimeline(state(),item).current;
        return select('step','เลือกขั้นตอน',Object.fromEntries(steps.map((step,index)=>[index,(index+1)+'. '+step.title])),String(initial))+
          field('title','ชื่อขั้นตอน',steps[initial].title,'text','maxlength="95" required')+note('note','รายละเอียด',steps[initial].note);
      }
      case 'checklist':return `<div class="fv-check-editor"><p class="fv-sub">เพิ่ม แก้ไข หรือลบรายการเสริมของรอบนี้</p>
        <div data-checklist-entries>${customChecklist(state(),item.id).map(checklistEntry).join('')}</div>
        ${button('เพิ่มรายการ','add-check-entry')}</div>`;
      case 'heli':return field('code','Flight',item.code,'text','required')+
        ['checkIn','departure','arrival'].map(k=>field(k,k,item[k],'time','required')).join('')+field('manifest','Manifest ref',item.manifest)+
        state().movements.filter(m=>m.active&&!m.executed&&m.rotationId===item.rotationId).map(m=>
          '<label class="fv-check"><input type="checkbox" name="passengers" value="'+esc(m.id)+'" '+(item.id&&m.flightId===item.id?'checked':'')+'>'+esc(person(m.personId).name+' · '+m.direction+' · '+(rotation().flights?.find(f=>f.id===m.flightId)?.code||'Unassigned'))+'</label>').join('');
      case 'outcome':return select('outcome','Passenger status',['Scheduled','Standby','No-show','Rescheduled'],item.outcome)+field('date','New rotation (Rescheduled)','', 'date');
      case 'review':return check('zero','ยืนยันไม่มีค่าใช้จ่ายในรอบนี้');
      case 'reopen':return field('reason','เหตุผล','','text','required');
      case 'limits':return select('type','Service',serviceTypes)+select('currency','Currency',['THB','USD','SGD','EUR','GBP'])+field('amount','Threshold','','number','required step="0.01" min="0"')+
        grid(['Service','Limit'],Object.entries(state().limits||{}).map(([key,v])=>[esc(key),esc(money(v,key.split(':')[1]))]));
      case 'hoReview':return '<div style="grid-column:1/-1"><p>พบ HO สองครั้งโดยไม่มี HI คั่น · เลือกเฉพาะคนที่ต้องย้ายวัน</p>'+
        item.pairs.map((p,i)=>'<div style="border:1px solid #cbdde7;border-radius:10px;padding:12px;margin-bottom:10px"><strong>'+esc(p.name)+'</strong>'+
        '<p>'+esc(showDate(p.from))+' '+p.from.slice(0,4)+' → '+esc(showDate(p.to))+' '+p.to.slice(0,4)+'</p>'+
        (p.blocked?'<small>มีรอบล็อก งานที่แก้เอง หรือข้อมูลขาดช่วง · คงเดิม</small>':
        '<div class="fv-actions"><label class="fv-check"><input type="radio" name="ho'+i+'" value="move" required> ย้ายวันขึ้นเรือ</label>'+
        '<label class="fv-check"><input type="radio" name="ho'+i+'" value="keep" '+(item.payload.hoReview?'checked':'')+'> '+(item.payload.hoReview?'คงทั้งสองรอบ':'เพิ่มรอบใหม่ · คงทั้งสองรอบ')+'</label></div>')+'</div>').join('')+
        '<small>ย้ายวันจะล้าง HO เดิมและเลขวันบนเรือก่อนวันใหม่ พร้อมปรับ Kantary โดยไม่ยกเลิกกับผู้ให้บริการ</small></div>';
      case 'confirmImport':return item.preview+check('confirm',item.payload.hoReview?'ยืนยันย้ายวันตามรายการนี้':'ยืนยันการนำเข้าตามรายการนี้');
      case 'import':return `<p>${esc(item.source)} · ${item.people.length} people · ${item.months.length} months</p>
        <p>HO and HI use the mapping in FVSB internal rules. Existing booking and audit records stay with their rotation.</p>
        <p>HarborFlow trial workspaces use fictional or de-identified records.</p>
        ${field('revision','Revision date',item.revision,'date','required')}
        <p style="grid-column:1/-1">ยึดตาม Excel ในช่วงวันที่เลือก ช่องว่างและรายชื่อที่ไม่มีในไฟล์จะล้างรายการเดิมจาก Excel ยกเว้นรอบที่ล็อกไว้ ตรวจรายการที่ถอนก่อนยืนยัน</p>
        ${field('from','From',item.months[0]+'-01','date','required')}${field('to','To',iso(Date.UTC(...item.months.at(-1).split('-').map(Number),0)),'date','required')}
        ${item.people.map((row,i)=>candidates(state(),row).length===1?'':select('match'+i,esc(row.name),emptyOption(rosterChoices(),'สร้างรายชื่อใหม่'))).join('')}`;
      case 'person':return field('name','Name',item.name,'text','required')+field('company','Company',item.company)+field('position','Position',item.position)+
        [...(record.grant.personal?['phone','email']:[]),'airport','airline','hotel','pickup','preferences'].map(k=>field(k,k,item[k])).join('')+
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
      case 'booking':return '<div class="fq-wrap"><div data-book-person></div><div class="fq-grid" data-quick></div>'+
        '<details class="fq-route" hidden><summary>เส้นทางและเวลา <span data-route-text></span></summary><div class="fq-grid" data-route-fields></div></details>'+
        '<div hidden data-booking-fields>'+
        select('rotationId','Rotation',roundChoices(),item.rotationId)+
        select('movementId','Movement',movementChoices(item.rotationId),item.movementId)+select('type','Service',serviceTypes,item.type)+
        field('date','Service date',item.date||state().rotations.find(r=>r.id===item.rotationId)?.date||today,'date','required')+field('time','Time',item.time,'time')+
        field('vendor','Vendor',item.vendor,'text','list="fv-hotel-options"')+
        `<datalist id="fv-hotel-options">${(state().policy.outboundHotels || defaultPolicy.outboundHotels).map(hotel=>`<option value="${esc(hotel)}"></option>`).join('')}</datalist>`+
        field('reference','Reference',item.reference)+
        select('status','Status',['Planned','Requested','Confirmed','Completed','Cancelled'],item.status)+
        check('consolidated','Training costs consolidated',item.consolidated)+
        '<div data-booking-details>'+bookingDetailsFields(item.type||'Flight',item)+'</div></div></div>';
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
        select('role','Role',['viewer','coordinator','finance','revoke'])+check('personal','Personal and permit documents')+
        check('medical','Medical documents')+check('finance','Reconciliation and finance');
      default:return '';
    }
  }
  function arrangeBooking(){
    const f=dialog.querySelector('form'),c=f.elements;
    const type=c.type.value, mid=c.movementId.value, m=movement(mid);
    const quick=f.querySelector('[data-quick]'),route=f.querySelector('[data-route-fields]');
    const title=f.querySelector('#fv-dialog-title');
    title.textContent=({Flight:'Flight Booking',Hotel:'Hotel Booking',Transportation:'Transportation',Training:'Training',Medical:'Medical'})[type]||type;
    const name=m?person(m.personId)?.name:'ทั้งรอบ';
    const round=state().rotations.find(r=>r.id===c.rotationId.value);
    f.querySelector('[data-book-person]').textContent=[name,m?(m.direction===state().policy.hoDirection?'HO':'HI'):'',round?.date].filter(Boolean).join(' · ');
    const fields={
      Flight:['flightNo','pnr','travelCue'],
      Hotel:['bookingType','vendor','checkIn','checkOut','reference'],
      Transportation:['time','pickup','destination','provider','driver'],
      Training:['course','vendor','reference','consolidated'],
      Medical:['vendor','time','reference']
    };
    const labels={date:'วันที่ใช้บริการ',status:'สถานะ',vendor:'ผู้ให้บริการ',reference:'เลขอ้างอิง',flightNo:'เลขเที่ยวบิน',origin:'ต้นทาง',destination:'ปลายทาง',arrivalTime:'เวลาถึง',time:'เวลา',airline:'สายการบิน',pickup:'จุดรับ',driver:'คนขับ / โทรศัพท์',course:'หลักสูตร',consolidated:'รวมค่าใช้จ่ายแล้ว'};
    if(type==='Flight')Object.assign(labels,{date:'วันเดินทาง',time:'เวลาออก'});
    if(type==='Hotel')Object.assign(labels,{vendor:'โรงแรม',date:'วันที่จองบริการ'});
    if(type==='Training')labels.reference=state().policy.trainingReferenceContact+' Ref';
    const place=(container,key)=>{
      const input=c.namedItem(key),label=input?.closest('label');
      if(!label)return;
      if(labels[key])for(const node of label.childNodes)if(node.nodeType===3)node.textContent=labels[key];
      label.classList.toggle('fq-wide',key==='flightNo'||key==='vendor'||key==='course');
      container.append(label);
    };
    if(!form.item.id&&!form.item.movementId)for(const key of ['rotationId','movementId','type'])place(quick,key);
    for(const key of ['date','status',...(fields[type]||['vendor','reference'])])place(quick,key);
    c.consolidated.closest('label').hidden=type!=='Training';
    route.parentElement.hidden=type!=='Flight';
    if(type==='Flight'){
      for(const key of ['origin','destination','time','arrivalTime','airline'])place(route,key);
      c.flightNo.placeholder='FD3523 หรือวาง FD3523 BFV DMK 0830 0925';
      c.flightNo.onpaste=event=>{
        const parsed=parseFlightLine(event.clipboardData?.getData('text'));
        if(!parsed)return;
        event.preventDefault();
        for(const [key,value] of Object.entries(parsed)){
          c[key].value=value;c[key].dataset.edited='true';
        }
        route.parentElement.open=true;
        bookingRoute(f);
      };
      bookingRoute(f);
    }
    if(form.item.id){
      for(const key of ['rotationId','type']){
        const input=c[key];
        for(const option of input.options)option.disabled=!option.selected;
      }
    }
    if(!form.item.id){
      suggestBooking();
      if(type==='Hotel'&&m&&m.direction===state().policy.hoDirection){
        if(!c.checkIn.dataset.edited)c.checkIn.value=plus(round.date,-1);
        if(!c.checkOut.dataset.edited)c.checkOut.value=round.date;
      }
      if(type==='Flight'){
        if(!c.vendor.value&&!c.vendor.dataset.edited)c.vendor.value='Travel Cue';
        for(const key of ['origin','destination'])if(!c[key].dataset.edited)c[key].value='';
        bookingRoute(f);
        if(m&&record.grant.personal){
          api('fvsb.airport',{id:mid}).then(({airport,suggestedName})=>{
            if(!f.isConnected||c.movementId.value!==mid||c.type.value!=='Flight')return;
            const leg=airportLeg(m.direction===state().policy.hoDirection?'HO':'HI',airport);
            for(const [key,value] of Object.entries(leg)){
              const input=c[key],code=String(value||'').trim().toUpperCase();
              if(!input.dataset.edited&&!input.value){
                if(code==='BKK/DMK')input.placeholder='BKK หรือ DMK';
                else if(/^[A-Z]{3}$/.test(code))input.value=code;
              }
            }
            if(suggestedName)f.querySelector('[data-book-person]').textContent+=' · โปรดตรวจสอบสนามบินจาก '+suggestedName;
            bookingRoute(f);
          }).catch(()=>{});
        }
      }
    }
    mountStayDates(f,type);
    mountStayPlaces(f,type);
  }
  function bookingRoute(f){
    const c=f.elements;
    if(c.type.value!=='Flight')return;
    f.querySelector('[data-route-text]').textContent=[c.origin.value||'ต้นทาง',c.time.value,'→',c.destination.value||'ปลายทาง',c.arrivalTime.value].filter(Boolean).join(' ');
  }
  function restoreBookingFields(f){
    f.querySelectorAll('.stay-date').forEach(slot=>slot.remove());
    for(const name of ['date','time','checkIn','checkOut','inTime','outTime'])f.elements.namedItem(name)?.closest('label')?.removeAttribute('hidden');
    const more=f.querySelector('[data-booking-fields]'),specific=f.querySelector('[data-booking-details]');
    for(const label of f.querySelectorAll('[data-quick]>label,[data-route-fields]>label')){
      const key=label.querySelector('input,select').name;
      const shared=['rotationId','movementId','type','date','status','time','vendor','reference','consolidated'].includes(key);
      (shared?more:specific).append(label);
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
    form.defaultContact=contact?.id||'';
    if (!controls.vendor.dataset.edited) controls.vendor.value=accommodation?.hotel || (controls.type.value==='Meals'?p.mealsCompany:contact?.organization || '');
    form.defaultPayer=accommodation?.roomPayer||p.outboundCompany;
    controls.vendor.setAttribute('list',controls.type.value==='Hotel'?'fv-hotel-options':'');
  }
  function taskEditor(item,locked) {
    const m=movement(item.movementId);
    const crew=person(m?.personId);
    const date=state().rotations.find(r=>r.id===item.rotationId)?.date;
    const info=[crew?.name,m?.direction,date].filter(Boolean).map(esc).join(' · ');
    const deps=new Set(item.dependencies || []);
    const candidates=state().tasks.filter(t=>t.rotationId===item.rotationId && t.id!==item.id &&
      (t.emergencyId||'')===(item.emergencyId||'') && !t.withdrawn);
    const choices=candidates.sort((a,b)=>Number(deps.has(b.id))-Number(deps.has(a.id))).map(t=>{
      const name=person(movement(t.movementId)?.personId)?.name;
      return `<label class="fv-check"><input type="checkbox" name="dependency" value="${esc(t.id)}" ${deps.has(t.id)?'checked':''}>
        <span>${esc(t.title)}${name?` · ${esc(name)}`:''}</span></label>`;
    }).join('');
    const canAttach=!locked && item.id && (item.evidenceCategory!=='personal'||record.grant.personal) &&
      (item.documentKind!=='Medical' && item.workflow!=='Medical'||record.grant.medical);
    const files=item.id?state().documents.filter(d=>d.taskId===item.id && d.file):[];
    return `<form class="fv-editor">
      <header><div class="fv-bar"><span>Checklist task</span><button type="button" data-fv="close-dialog" aria-label="ปิด">×</button></div>
        <h2 id="fv-dialog-title">${item.id?esc(item.title):'เพิ่มงานใน Checklist'}</h2>
        <div class="fv-actions">${info}${item.mandatory?chip('งานบังคับ','wait'):''}${locked?chip('อ่านอย่างเดียว'):''}</div>
      </header>
      <fieldset ${locked?'disabled':''} class="fv-editor-fields">
        ${item.id?'':field('title','ชื่องาน','','text','required autofocus')+select('movementId','ลูกเรือ',movementChoices(item.rotationId),item.movementId)}
        ${select('status','สถานะ',statuses,item.status)}
        ${select('priority','ความสำคัญ',['Low','Normal','High','Urgent'],item.priority||'Normal')}
        ${field('pic','ผู้รับผิดชอบ (PIC)',item.pic,'text','placeholder="ระบุชื่อผู้รับผิดชอบ"')}
        ${field('due','วันครบกำหนด',item.due,'date')}
        <label class="fv-wide">หมายเหตุ<textarea name="remarks" rows="2" maxlength="1600" placeholder="เพิ่มรายละเอียดถ้ามี">${esc(item.remarks)}</textarea></label>
        ${item.id?'':`<div class="fv-wide fv-actions">${check('mandatory','งานบังคับ')}${check('compliance','ต้องมีหลักฐาน Compliance')}</div>`}
        <details class="fv-wide"><summary>การติดตามและผู้ติดต่อ${item.followUp?' · '+esc(item.followUp):item.externalContact?' · มีผู้ติดต่อ':''}</summary>
          <div class="fv-follow">${field('followUp','วันติดตาม',item.followUp,'date')}${select('externalContact','ผู้ติดต่อภายนอก',contactChoices(),item.externalContact)}</div>
        </details>
        <details class="fv-wide"><summary>งานที่ต้องเสร็จก่อน <span data-dep-count>${deps.size}</span></summary>
          ${choices?`<input type="search" data-dep-search aria-label="ค้นหางาน" placeholder="ค้นหางานหรือชื่อลูกเรือ">
            <div class="fv-deps">${choices}</div><small hidden data-no-match>ไม่พบงานที่ค้นหา</small>`:'<small>ไม่มีงานอื่นในรอบนี้</small>'}
        </details>
      </fieldset>
      ${item.requiresAttachment?'<p class="fv-evidence">ต้องแนบหลักฐานก่อนยืนยันหรือปิดงาน</p>':''}
      ${files.length?`<div class="fv-actions">${files.map(d=>attachment(d.id,d.label)).join('')}</div>`:''}
      ${item.completion?`<small>เสร็จเมื่อ ${esc(new Date(item.completion).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'}))}</small>`:''}
      <div class="fv-notice fv-error" role="alert"></div>
      <footer class="fv-bar"><div class="fv-actions">${canAttach?button('แนบหลักฐาน','task-document',item.id):''}${item.id?button('ประวัติ','task-history',item.id):''}</div>
        <div class="fv-actions">${button(locked?'ปิด':'ยกเลิก','close-dialog')}${locked?'':'<button class="primary" type="submit">บันทึก</button>'}</div></footer>
    </form>`;
  }
  dialog.addEventListener('input',event=>{
    const el=event.target;
    if (el.name==='dependency') {
      dialog.querySelector('[data-dep-count]').textContent=dialog.querySelectorAll('[name="dependency"]:checked').length;
    }
    if (el.hasAttribute('data-dep-search')) {
      const term=el.value.trim().toLowerCase();
      const rows=dialog.querySelectorAll('.fv-deps label');
      rows.forEach(row=>row.hidden=!row.textContent.toLowerCase().includes(term));
      dialog.querySelector('[data-no-match]').hidden=Array.from(rows).some(row=>!row.hidden);
    }
  });
  dialog.addEventListener('keydown',event=>{
    if(event.key==='Enter' && event.target.hasAttribute('data-dep-search')) event.preventDefault();
  });

  function reviewHO(payload){
    const s=state();
    const merged=mergeRoster({...s,people:structuredClone(s.people)},payload,message=>{throw Error(message)});
    const pairs=duplicateHO(s,merged,Date.now());
    if(!pairs.length)return false;
    showForm('hoReview',{payload,pairs});
    return true;
  }
  function showForm(kind,item={}) {
    form={kind,item};
    const lock=item.restricted||(!editable()&&!(financeEditor()&&['financial','recurring-charge'].includes(kind))) || ['task','booking','financial'].includes(kind) && item.id &&
      state().rotations.find(r=>r.id===item.rotationId)?.phase==='Closed';
    dialog.innerHTML=kind==='task'?taskEditor(item,lock):`<form><div class="fv-bar"><h2 id="fv-dialog-title">${titles[kind]}</h2><button type="button" class="secondary" data-fv="close-dialog">Close</button></div>
      <fieldset class="fv-form">${formFields(kind,item)}</fieldset><div class="fv-notice fv-error" role="alert"></div>
      ${lock?'':'<button class="primary" type="submit">Save</button>'}</form>`;
    if (!dialog.open) dialog.showModal();
    if(kind==='hoReview'){
      dialog.querySelector('h2').textContent='ตรวจ HO ซ้ำ · '+item.pairs.length+' รายการ';
      dialog.querySelector('[data-fv="close-dialog"]').textContent='ยกเลิก';
      dialog.querySelector('[type=submit]').textContent='ตรวจสอบก่อนบันทึก';
    }
    if(kind==='import'||kind==='confirmImport')dialog.querySelector('[type=submit]').textContent=kind==='import'?'ดูผลต่าง':'Confirm Import';
    if(kind==='confirmImport'&&item.payload.hoReview){
      dialog.querySelector('h2').textContent='ตรวจการย้ายวันขึ้นเรือ';
      dialog.querySelector('[type=submit]').textContent='ยืนยันย้ายวัน';
    }
    if(kind==='booking'){
      arrangeBooking();
      dialog.querySelector('[type=submit]')?.replaceChildren('บันทึกการจอง');
      if(lock)dialog.querySelector('fieldset').disabled=true;
      dialog.scrollTop=0;
    }
  }
  root.addEventListener('change',async event=>{
    const f=event.target.closest('form[data-medical="visit"]');
    if(!f||event.target.name!=='date')return;
    const label=f.querySelector('.fv-med-age');
    const on=f.elements.date.value;
    for(const option of f.querySelectorAll('input[type=radio]'))option.checked=false;
    label.textContent=on?'กำลังตรวจสอบโปรแกรม…':'เลือกวันนัดเพื่อดูโปรแกรมที่แนะนำตามอายุ';
    if(!on)return;
    let program='';
    try{({program}=await api('fvsb.medicalProgram',{id:f.dataset.mid,entityId:on}));}catch{}
    if(f.isConnected&&on===f.elements.date.value)
      label.textContent=program?'แนะนำตามอายุวันนัด · '+program+' · ยืนยันโปรแกรมและ คร.5':"ตรวจอายุจาก Crew’s details ไม่ได้ · โปรดเลือกโปรแกรมและ คร.5";
  });
  // Keep native checkbox feedback while writes share a single workspace revision.
  const checksPending=new Map();
  const guardChecks=e=>{e.preventDefault();e.returnValue='';};
  function queueCheck(key,build){
    checksPending.set(key,build);
    window.addEventListener('beforeunload',guardChecks);
    if(!saving)void flushChecks();
  }
  async function flushChecks(){
    if(saving||!checksPending.size)return;
    saving=true;
    let failure='',savedStay=false,sheetMessage='';
    try{
      say(pendingStays.size?'กำลังบันทึกรายการ…':'กำลังบันทึก Checklist…');
      // Collect adjacent taps without waiting again for clicks queued during a request.
      if(!pendingStays.size)await new Promise(resolve=>setTimeout(resolve,batchMs));
      while(checksPending.size){
        if(navigator.onLine===false){
          say('ออฟไลน์ · รอส่งรายการเมื่อเชื่อมต่ออีกครั้ง กรุณาอย่าปิดหน้านี้');
          await new Promise(resolve=>window.addEventListener('online',resolve,{once:true}));
          say('กำลังตรวจสอบและบันทึกรายการ…');
          continue;
        }
        const changes=[];
        let change;
        for(const [key,build] of checksPending){
          const next=build();
          if(next&&next.action!=='task'&&changes.length)break;
          checksPending.delete(key);
          if(!next)continue;
          if(next.action!=='task'){change=next;break;}
          const {id,status,rotationId,movementId,title,serviceCheck}=next.input;
          changes.push(id?{id,status}:{rotationId,movementId,title,serviceCheck,status});
          if(changes.length===32)break;
        }
        if(changes.length)change={action:'checklist-save',input:{changes}};
        if(!change)continue;
        const value=await submitChange(change);
        if(!value.state)throw Error('ไม่พบผลการบันทึก');
        record=value;
        if(change.action==='booking'){
          savedStay=true;
          pendingStays.delete(change.input.movementId+':'+change.input.type);
          if(value.medicalSync?.message)sheetMessage=' · '+value.medicalSync.message;
        }
      }
    }catch(error){
      failure=(pendingStays.size?'บันทึกรายการไม่ครบ · ':'บันทึก Checklist ไม่ครบ · ')+error.message;
      for(const [key,item] of pendingStays)stayDrafts.set(key,item.draft);
      pendingStays.clear();
      checksPending.clear();
    }finally{
      window.removeEventListener('beforeunload',guardChecks);
      saving=false;
      const focus=document.activeElement?.dataset.fvCheck;
      render();
      if(focus)find('[data-fv-check="'+CSS.escape(focus)+'"]')?.focus({preventScroll:true});
      say(failure||(savedStay?'บันทึกรายการแล้ว'+sheetMessage:'บันทึก Checklist แล้ว'),!!failure);
    }
  }
  async function command(action,input,trainingWarning='') {
    if (saving||loading||record?.state.summary) return false;
    saving=true;
    const letter=body.querySelector('.fv-letter');
    if(letter)letter.inert=true;
    const submit=dialog.querySelector('[type=submit]');
    if (submit) submit.disabled=true;
    try {
      const value=await submitChange({action,input});
      if (value.state) record=value;
      if(action==='email-draft'&&composer){
        const row=rotationDrafts(rotation()).find(d=>draftKey(d)===draftKey(composer));
        if(row){composer.draft={...row};composer.changed=false;emailEdits.delete(draftKey(composer));}
      }
      if (action==='phase'||action==='fly') Object.assign(timeline,{step:null,person:'',service:'',page:0});
      if (action==='rotation') {rotationId=value.result.id;view='rotation';}
      if (action==='emergency') {view='documents';query='';statusFilter='';}
      if (action==='import') {
        month=state().schedule.months.includes(month)?month:state().schedule.months.find(m=>m>=today.slice(0,7))||state().schedule.months.at(-1);
        view='planner';
      }
      if (dialog.open) dialog.close();
      render();
      if(value.kantarySync){
        const k=value.kantarySync;
        say(!k.ok?'บันทึก Planner แล้ว · รอซิงก์ Kantary อัตโนมัติ':k.review?
          'บันทึกแล้ว · ตรวจรายการ Kantary เพิ่มเติม '+k.review+' รายการ':
          k.count?'บันทึก Planner และซิงก์ Kantary แล้ว':'บันทึกแล้ว · ไม่มีรอบ HO เปลี่ยนแปลง',!k.ok||!!k.review);
      }else if(value.medicalSync){
        const sync=value.medicalSync;
        say(sync.ok?'ซิงก์ Google Sheets แล้ว':'บันทึกใน HarborFlow แล้ว · '+sync.message,!sync.ok);
      }else say(action==='email-draft'?'':'Saved');
      if(action==='import'&&trainingWarning)root.querySelector('[data-planner-drop]')?.insertAdjacentHTML('beforebegin',trainingWarning);
      if (view==='activity'||view==='access') await loadAux();
      return true;
    } catch(error) {
      const notice=dialog.open?dialog.querySelector('[role=alert]'):null;
      if (notice) notice.textContent=error.message;
      else say(error.message,true);
      return false;
    } finally {saving=false;if(letter)letter.inert=false;if (submit?.isConnected) submit.disabled=false;void flushChecks();}
  }
  dialog.addEventListener('invalid',event=>{
    if(form?.kind!=='booking')return;
    for(let node=event.target.parentElement;node&&node!==dialog;node=node.parentElement){
      if(node.tagName==='DETAILS')node.open=true;
    }
  },true);
  dialog.addEventListener('submit',async(event)=>{
    event.preventDefault();
    if (!form || saving || (!editable()&&!(financeEditor()&&['financial','recurring-charge','cue'].includes(form.kind)))) return;
    const {kind,item}=form;
    const data=new FormData(event.target);
    const input=Object.fromEntries(data);
    if (item.id) input.id=item.id;
    if (item.rotationId && !input.rotationId) input.rotationId=item.rotationId;
    try {
      if(kind==='chooseTicket')return reviewMailTicket(form.ticket,Number(input.part),input.flight);
      if(kind==='financial'&&item.serviceInvoice){
        const taxes=minorUnits(input.taxes);
        const payload={...input,bookingId:item.bookingId,serviceInvoice:true,serviceTaxes:taxes,amount:minorUnits(input.amount)+taxes};
        if(!item.rideMid)return await command('financial',payload);
        const {date,time,provider,pickup,destination}=input;
        const key=item.rideMid+':Transportation',draft=stayDrafts.get(key);
        stayDrafts.delete(key);
        const ok=await command('financial',{...payload,movementId:item.rideMid,newRide:{date,time,provider,pickup,destination}});
        if(!ok&&draft)stayDrafts.set(key,draft);
        return ok;
      }
      if(kind==='cue'){
        const {bookingType,passenger,flightDetails,documentDate}=input;
        const fare=minorUnits(input.fare),taxes=minorUnits(input.taxes),credit=minorUnits(input.credit);
        if(credit>fare+taxes)throw Error('Credit Note ต้องไม่เกิน Total');
        const invoice={...item,reference:input.reference,vendor:'Travel Cue',currency:input.currency,
          amount:fare+taxes-credit,status:'Pending',cue:{bookingType,passenger,flightDetails:invoiceFlightText(flightDetails),documentDate,fare,taxes,credit}};
        return form.ticket?await command('document',{...form.ticket,ticketInvoice:invoice}):await command('financial',invoice);
      }
      if(kind==='import'||kind==='hoReview'){
        const payload=kind==='hoReview'?{...item.payload}:{...item,revision:input.revision,from:input.from,to:input.to,mode:'full',confirmed:true,
          people:item.people.map((row,i)=>({...row,crewId:input['match'+i]||row.crewId}))};
        if(kind==='hoReview'){
          const moves=item.pairs.filter((p,i)=>input['ho'+i]==='move');
          if(payload.hoReview&&!moves.length)throw Error('เลือกย้ายวันอย่างน้อย 1 รายการ หรือกดยกเลิก');
          if(moves.length)payload.hoMoves=moves.map(p=>p.key);
          if(payload.hoReview){
            payload.from=moves.map(p=>p.from).sort()[0];
            payload.to=moves.map(p=>p.to).sort().at(-1);
          }
        }
        const after=applyFvsb(state(),{action:'import',input:payload},{now:new Date().toISOString(),id:()=>crypto.randomUUID(),actor:record.login}).state;
        const diff=rosterDiff(state(),after);
        const rows=[];
        const rest=diff.added.slice();
        const on=m=>after.rotations.find(r=>r.id===m.rotationId)?.date;
        const moves=after.revisions.at(-1).hoMoves||[];
        for(const m of diff.removed){
          const move=moves.find(p=>p.personId===m.personId&&p.from===on(m)&&m.direction===after.policy.hoDirection);
          const i=rest.findIndex(x=>x.personId===m.personId&&x.direction===m.direction&&(!move||on(x)===move.to));
          const target=i>=0?on(rest.splice(i,1)[0]):move?.to;
          rows.push([target?'ย้ายวัน':'ถอน',esc(person(m.personId)?.name),importDate(on(m)),importDate(target)]);
        }
        for(const m of rest)rows.push(['เพิ่ม',esc(after.people.find(p=>p.id===m.personId)?.name),'—',importDate(on(m))]);
        const locked=state().rotations.filter(r=>r.date>=payload.from&&r.date<=payload.to&&(r.partial||['Executed','Reconciliation','Closed'].includes(r.phase)));
        const duplicates=kind==='import'?duplicateHO(after,{...after.schedule,from:payload.from,to:payload.to},Date.now()):[];
        const warning=duplicates.length?'<p>พบ HO ซ้ำ '+duplicates.length+' รายการ · คงวันที่ตาม Excel หากต้องการย้ายวัน ให้ใช้ “ตรวจ HO ซ้ำ” หลังนำเข้า</p>':'';
        let trainingWarning='';
        try{
          const {plans}=await api('fvsb.trainingPlan');
          const affected=clashes(plans,planCrew(after,[]),today);
          if(affected.length)trainingWarning='<section role="alert"><h3>ตรวจตารางอบรม · '+affected.length+' รายการ</h3>'+
            grid(['ลูกเรือ','หลักสูตร','วันอบรม','เหตุผล'],affected.map(x=>[esc(x.name),esc(x.course),importDate(x.start)+' – '+importDate(x.end),esc(x.reason)]),'')+'</section>';
        }catch{trainingWarning='<p role="alert">ยังตรวจตารางอบรมไม่ได้ · โปรดตรวจใน Training Planner</p>'}
        const preview='<div style="grid-column:1/-1">'+trainingWarning+warning+(locked.length?'<p>ข้ามรอบที่ล็อก · '+esc(locked.map(r=>importDate(r.date)).join(', '))+'</p>':'')+'<p>'+esc(payload.mode+' · '+importDate(payload.from)+' – '+importDate(payload.to))+' · คงเดิม '+diff.unchanged+'</p>'+
          grid(['รายการ','ชื่อ','เดิม','ใหม่'],rows,'ไม่มีการเปลี่ยนรอบ')+'<h3>ตรวจสอบการจองเดิม · '+diff.affected.length+'</h3>'+
          grid(['Service','Reference','Status'],diff.affected.map(b=>[esc(b.type),esc(b.number||b.reference),esc(b.status)]))+
          '</div>';
        return showForm('confirmImport',{payload,preview,trainingWarning});
      }
      if(kind==='confirmImport'){
        if(!data.has('confirm'))throw Error('กรุณาตรวจรายการและยืนยัน');
        return await command('import',item.payload,item.trainingWarning);
      }
      if(kind==='heli')input.passengers=data.getAll('passengers');
      if(kind==='review')input.zero=data.has('zero');
      if(kind==='outcome')input.movementId=item.id;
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
        // Only update fields exposed by the compact form. Keep money in minor units.
        const details={...item.details};
        for(const key of ['inTime','outTime','travelCue','pnr','driver','checkIn','checkOut','airline','flightNo',
          'origin','arrivalTime','course','provider','pickup','destination']){
          if(data.has(key))details[key]=input[key];
        }
        if(input.type==='Hotel'){
          details.bookingType=input.bookingType;
          if(!item.id)details.payer=form.defaultPayer;
          if(input.checkIn&&input.checkOut)details.dayUse=input.checkIn===input.checkOut;
        }
        Object.assign(input,{details,consolidated:input.type==='Training'?data.has('consolidated'):item.consolidated,
          cost:item.cost??0,estimate:item.estimate,currency:item.currency,pic:item.pic??record.login,
          contactId:item.id?item.contactId:form.defaultContact,remarks:item.remarks,approvalEvidence:item.approvalEvidence,
          members:(item.members||[]).filter(id=>id!==input.movementId),split:item.split,
          custom:item.split==='Custom'?item.shares.map(x=>x.amount):undefined});
      }
      if (['limits','financial','recurring-charge'].includes(kind)) input.amount=minorUnits(input.amount);
      if (kind==='recurring') for (const k of ['year','month','day']) input[k]=Number(input[k]);
      if (kind==='document') {input.taskId=item.taskId||'';input.file=await fileBody(input.file);}
      await command(kind,input);
    } catch(error) {dialog.querySelector('[role=alert]').textContent=error.message;}
  });
  root.addEventListener('click',async event=>{
    const target=event.target.closest('button[data-fv]');
    if (!target) return;
    const {fv:action,id}=target.dataset;
    if(['review-letter','save-letter','save-template'].includes(action)&&composer?.template==='flight-request'&&
      (find('.fv-quote[data-dirty]')||quoteChanged(composer))){
      find('.fv-quote').open=true;
      say('กรุณาตรวจสอบเที่ยวบินแล้วกดอัปเดตรายชื่อในอีเมล',true);
      return;
    }
    if(composer?.hotelMonth&&!composer.roomCount&&['review-letter','save-letter'].includes(action))return say('ไม่มีรายชื่อ HO สำหรับ Kantary ในเดือนที่เลือก',true);
    if(composer?.template==='medical'&&action==='review-letter'&&(!composer.movementId||/\[[^\]\n]+\]/.test(composer.draft.subject+' '+composer.draft.body)))return say('เลือกลูกเรือและนัดตรวจ หรือกรอกข้อมูลในวงเล็บ [ ] ให้ครบ',true);
    if(composer?.loadingGuest&&['save-letter','save-template','review-letter'].includes(action))return say('กำลังตรวจสอบอีเมลลูกเรือ');
    if(composer?.loadingHotel&&['save-letter','save-template','review-letter'].includes(action))return say('กำลังตรวจเบอร์โทร กรุณารอสักครู่');
    if(action==='reload')composer=null;
    if (action==='reload') {void load();return;}
    if (!record||saving||loading) return;
    if(['round-day','planner-bills','view','rooming','review-ho'].includes(action)&&!await ensureDetails())return;
    switch(action) {
      case 'review-ho':{
        if(!editable())break;
        const sc=state().schedule;
        const months=[...new Set([...sc.months,...Object.keys(sc.archivedMonths||{})])].filter(m=>m>=today.slice(0,7)).sort();
        try{
          if(!months.length||!reviewHO({hoReview:true,mode:'partial',confirmed:true,source:sc.source,revision:sc.revision,months,people:[],
            from:months[0]+'-01',to:iso(Date.UTC(...months.at(-1).split('-').map(Number),0))}))say('ไม่พบ HO ซ้ำตั้งแต่วันนี้');
        }catch(error){say(error.message,true)}
        break;
      }
      case 'planner-bills':showPlannerBills(id);break;
      case 'planner-upload':if(editable())find('[data-fv-upload]')?.click();break;
      case 'stay-invoice':selectServiceBill(id);break;
      case 'stay-bill':serviceBill(id);break;
      case 'cue':showCue(id,timeline.person);break;
      case 'fi-clear':invoiceType=invoiceMonth=query=statusFilter='';renderBody();break;
      case 'fi-cancel':invoiceEdit=null;renderBody();say('');break;
      case 'remove-invoice':{
        const line=state().financial.find(f=>f.id===id);
        if(!line||!canFinance()||line.status!=='Pending')break;
        const booking=state().bookings.find(b=>b.id===line.bookingId);
        if(!booking)break;
        const summary=[booking.type,line.reference,line.vendor,invoiceNumber(line.amount)+' '+line.currency].filter(Boolean).join(' · ');
        if(window.confirm('ลบ Invoice นี้หรือไม่?\n'+summary+'\nการจองและ E-ticket จะยังอยู่ สถานะจะกลับเป็นรอ Invoice')){
          if(await command('remove-invoice',{id}))say('ลบ Invoice แล้ว · เก็บการจองและไฟล์แนบไว้ครบ');
        }
        break;
      }
      case 'fi-save':void saveInvoice(id);break;
      case 'fi-edit':{
        if(!canFinance())break;
        if(invoiceEdit&&invoiceEdit.id!==id)return say('บันทึกหรือยกเลิกรายการที่กำลังแก้ไขก่อน',true);
        const row=flightInvoices(state()).find(r=>r.b.id===id);
        if(!row?.line||!writableInvoice(row))break;
        const {line}=row;
        invoiceEdit={id,revision:record.revision,reference:line?.reference||'',amount:line?currencyInput(line.amount/100):'',
          status:line?.status||'Pending',remarks:line?.remarks||''};
        renderBody();find('[data-fi="status"]')?.focus();break;
      }
      case 'save-agent-flight':{
        const field=find('[data-agent-flight]');
        if(field&&movement(id)?.flightMode==='agent')void saveArrival(id,'agent',field.value);
        break;
      }
      case 'fs-back':composer=null;renderBody();break;
      case 'fs-person':case 'fs-service':{
        const active=rotationTimeline(state(),rotation()).rows;
        const row=active.find(x=>x.m.id===(action==='fs-person'?id:timeline.person))||active[0];
        if(!row)break;
        const type=timeline.service||'';
        Object.assign(timeline,{rotation:rotation().id,step:4,person:row.m.id,service:action==='fs-person'?type:type===id?'':id});
        composer=null;renderBody();break;
      }
      case 'fs-doc':{
        const m=movement(timeline.person);
        if(m?.active&&m.rotationId===rotation()?.id&&editable()&&['Training','Visa','Medical'].includes(id)&&(id!=='Medical'||record.grant.medical))showForm('document',{personId:m.personId,kind:id});
        break;
      }
      case 'fs-add':{
        const rows=rotationTimeline(state(),rotation()).rows;
        const row=rows.find(x=>x.m.id===timeline.person)||rows[0];
        if(row&&editable()&&serviceTypes.includes(id))showForm('booking',{rotationId:rotation().id,movementId:row.m.id,type:id});
        break;
      }
      case 'stage':case 'crew-focus':case 'task-page': {
        composer=null;
        if (action==='task-page') timeline.page=Math.max(0,timeline.page+Number(id));
        else Object.assign(timeline,{step:action==='stage'?Number(id):4,page:0,
          person:action==='stage'?timeline.person:id,service:target.dataset.service||(action==='stage'?timeline.service:'')});
        renderBody();
        const panel=find('.fv-step-panel');
        if (panel && (panel.getBoundingClientRect().top<0 || action==='crew-focus')) panel.scrollIntoView({block:'start'});
        break;
      }
      case 'crew-filter':timeline.showPeople=true;timeline.filter=id;renderBody();break;
      case 'mail-reminder':{
        const d=state().emailDrafts.find(d=>d.id===id);
        if(d)openEmail(state().rotations.find(r=>r.id===d.rotationId),d.step,d.template,d.movementId,d.bookingId,false,d.hotelMonth||state().rotations.find(r=>r.id===d.rotationId)?.date.slice(0,7));
        break;
      }
      case 'compose-step': {
        const r=rotation();
        if (!r) break;
        const step=Number(id);
        const recent=lastSelection.get(r.id+'|'+step);
        const latest=recent&&(!recent.movementId||movement(recent.movementId)?.active)?recent:lastDraft(r,step);
        if (target.dataset.mid || target.dataset.template) openEmail(r,step,target.dataset.template,target.dataset.mid);
        else openEmail(r,step,latest?.template,latest?.movementId,latest?.bookingId,false,latest?.hotelMonth);
        break;
      }
      case 'drafts':{
        const drafts=rotationDrafts(rotation()).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
        mailDialog('Drafts',drafts.map(d=>button((compactStages.indexOf(mailStage(d))+1)+'. '+d.subject,'open-letter',d.id)).join('')||'<p>ยังไม่มีร่างในรอบนี้</p>');break;
      }
      case 'open-letter':{
        const d=rotationDrafts(rotation()).find(x=>x.id===id);
        if(d)openEmail(rotation(),d.step,d.template,d.movementId,d.bookingId,false,d.hotelMonth||state().rotations.find(r=>r.id===d.rotationId)?.date.slice(0,7));break;
      }
      case 'bcc':find('.fv-bcc').hidden=false;find('.fv-bcc input').focus();break;
      case 'contacts-picker':{
        const contacts=state().contacts.filter(c=>c.email);
        mailDialog('Contacts',select('recipient','เพิ่มผู้รับ',isCrewManifest(composer.template)?['Cc','Bcc']:['To','Cc','Bcc'])+contacts.map(c=>button(c.name+' · '+c.email,'pick-contact',c.id)).join('')||'');
        break;
      }
      case 'pick-contact':{
        const field=dialog.querySelector('[name=recipient]').value.toLowerCase();
        const input=find('.fv-letter [name='+field+']');
        const email=state().contacts.find(c=>c.id===id)?.email;
        if(email){input.value=[input.value,email].filter(Boolean).join('; ');input.dispatchEvent(new Event('input',{bubbles:true}));}
        if(field==='bcc')find('.fv-bcc').hidden=false;
        dialog.close();break;
      }
      case 'remove-file':delete mailFiles.get(draftKey(composer))[id];renderBody();break;
      case 'kantary-refresh':
        if(composer?.hotelMonth&&(!emailEdits.has(draftKey(composer))||window.confirm('สร้างอีเมลใหม่จาก Planner และแทนที่ข้อความที่แก้ไขไว้หรือไม่?')))
          openEmail(rotation(),composer.step,composer.template,composer.movementId,composer.bookingId,true,composer.hotelMonth);
        break;
      case 'hotel-text':composer.editText=!composer.editText;renderBody();break;
      case 'format':{
        const el=find('.fv-letter textarea[name=body]'),start=el.selectionStart,end=el.selectionEnd,selected=el.value.slice(start,end);
        const value=id==='list'?selected.split('\n').map(line=>'• '+line).join('\n'):id==='number'?selected.split('\n').map((line,i)=>(i+1)+'. '+line).join('\n'):id==='clear'?selected.replace(/\*\*|__|~~/g,''):id+selected+id;
        el.focus();
        if(id==='undo'||id==='redo')document.execCommand(id);
        else {if(!document.execCommand('insertText',false,value))el.setRangeText(value,start,end,'end');
          if(!selected&&['**','__','~~'].includes(id))el.setSelectionRange(start+2,start+2);}
        el.dispatchEvent(new Event('input',{bubbles:true}));break;
      }
      case 'quote-apply':applyQuote();break;
      case 'save-letter':case 'save-template':{
        if(!composer||!editable())break;
        const {rotationId,step,template,movementId,bookingId,draft}=composer;
        if(isCrewManifest(template)&&!draft.to){say(composer.lookup||'ตรวจสอบผู้รับ',true);break;}
        const input={rotationId,step,template,movementId,bookingId,hotelMonth:composer.hotelMonth,...emailValues(draft),quoteRows:draft.quoteRows,mailStatus:draft.mailStatus==='Sent'?'Draft':draft.mailStatus,followUp:draft.followUp,sent:draft.sent===true};
        if(action==='save-template'&&(state().mailTemplates||[]).some(t=>t.template===template)&&!window.confirm('แทนที่แม่แบบส่วนตัวของอีเมลประเภทนี้หรือไม่?'))break;
        target.disabled=true;
        void command(action==='save-template'?'mail-template':'email-draft',input).then(ok=>{
          target.disabled=false;
          if(ok&&composer){const label=find('[data-mail-state]');if(label)label.textContent=action==='save-template'?'บันทึกแม่แบบแล้ว':'บันทึกร่างแล้ว';}
        });break;
      }
      case 'review-letter':{
        if(composer?.template==='flight-request'&&!composer.draft.to?.trim()){
          find('#fv-letter-to')?.focus();
          say('กรุณาระบุ To ของ Travel Cue ก่อนตรวจสอบอีเมล',true);break;
        }
        if(composer?.template==='flight-request'&&composer.draft.body.includes('[Flight details]')){
          say('กรุณากรอกรายละเอียดเที่ยวบินให้ครบก่อนตรวจสอบอีเมล',true);break;
        }
        const d=composer.draft;
        if(isCrewManifest(composer.template)&&!d.to){say(composer.lookup||'ตรวจสอบผู้รับ',true);break;}
        showReview(d);break;
      }
      case 'smart-share':void smartShare(target);break;
      case 'native-mail-share':void shareMailFiles();break;
      case 'copy-web-mail':void copyWebMail(target);break;
      case 'download-draft': {
        if (!composer || !editable()) break;
        const item=composer;
        const values={...item.draft,...mailFiles.get(draftKey(item))};
        const notice=dialog.querySelector('[role="alert"]');
        const definition=emailTemplates[item.template];
        if (definition.direction && movement(item.movementId)?.direction!==definition.direction) {
          notice.textContent='เลือกลูกเรือให้ตรงกับทิศทางของเทมเพลต';break;
        }
        if (definition.files?.length && !record.grant.personal) break;
        if(isHotel(item.template)&&values.body.includes('No.\t')&&!values.body.match(/^\d+\t/m)){
          notice.textContent='ไม่มีรายชื่อใน Rooming List เดือนนี้';break;
        }
        if(isHotel(item.template)&&/\[[^\]\n]+\]/.test(values.body+' '+values.subject)){
          notice.textContent='กรุณากรอกข้อมูลในวงเล็บ [ ] ให้ครบก่อนดาวน์โหลด';break;
        }
        void (async()=>{
          target.disabled=true;
          try {
            if(isCrewManifest(item.template)){
              const latest=await api('fvsb.joining',{id:item.movementId,template:item.template});
              if(composer!==item||!latest.email||latest.email!==values.to)throw Error("ผู้รับใน Crew's details เปลี่ยนไป กรุณาเปิดร่างใหม่");
            }
            const email=await exportRotationEmail(item.template,emailValues(values),values);
            const url=URL.createObjectURL(new Blob([email],{type:'message/rfc822'}));
            const link=document.createElement('a');
            link.href=url;link.download='FVSB-'+item.r.date+'-'+item.template+'.eml';link.click();
            setTimeout(()=>URL.revokeObjectURL(url),1000);
            notice.textContent='';
          } catch(error) {notice.textContent=error.message;}
          finally {target.disabled=false;}
        })();
        break;
      }
      case 'heli':showForm('heli',{rotationId,...rotation().flights?.find(f=>f.id===id)});break;
      case 'fly':if(window.confirm('ยืนยันว่าเที่ยวบินนี้เดินทางแล้ว?'))void command('fly',{id,rotationId});break;
      case 'outcome':showForm('outcome',movement(id));break;
      case 'reopen':case 'review':showForm(action,{rotationId:id});break;
      case 'limits':showForm('limits');break;
      case 'approve':void command('approve',{id});break;
      case 'planner-column':
        if(hiddenColumns.has(id))hiddenColumns.delete(id);else hiddenColumns.add(id);
        renderBody();
        body.querySelector('[data-fv="planner-column"][data-id="'+id+'"]')?.focus({preventScroll:true});
        break;
      case 'planner-wide':widePlanner=!widePlanner;renderBody();break;
      case 'planner-back':
      case 'planner-forward':{
        const grid=find('.fv-month-scroll');
        const day=grid?.querySelector('thead [data-planner-day]');
        if(day)grid.scrollLeft+=(action==='planner-back'?-7:7)*day.getBoundingClientRect().width;
        break;
      }
      case 'planner-range':resetCalendar=true;month=today.slice(0,7);renderBody();break;
      case 'rooming':roomingList(id);break;
      case 'view': historyFor='';go(id);break;
      case 'week':week=plus(week,7*Number(id));renderBody();break;
      case 'round-day':
        openDay(id);
        if(target.dataset.mid){Object.assign(timeline,{person:target.dataset.mid,step:4,page:0,filter:'all',service:''});renderBody();}
        break;
      case 'round-bookings': {
        if (rotation()?.id!==id) break;
        form=null;
        dialog.innerHTML=`<div class="fv-bar"><h2 id="fv-dialog-title">รายการจอง · ${esc(rotation().date)}</h2>${button('Close','close-dialog')}</div>
          ${bookingCards(state().bookings.filter(b=>b.rotationId===id))}`;
        dialog.showModal();
        break;
      }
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
      case 'attach-ticket':
        if(form?.kind==='cue'&&form.ticket&&dialog.open)await command('document',form.ticket);
        break;
      case 'remove-ticket':{
        const doc=state().documents.find(d=>d.id===id);
        if(doc&&record.grant.personal&&editable()&&window.confirm('ลบตั๋วของ '+person(doc.personId)?.name+' ทั้งหมด '+flightTickets(state().documents,doc.taskId).length+' ไฟล์? การจองและ Invoice จะยังอยู่')){
          if(await command('remove-ticket',{id}))ticketReads.delete(id);
        }
        break;
      }
      case 'edit-booking':{
        const b=state().bookings.find(b=>b.id===id);
        if(!b)break;
        const card=root.querySelector('[data-ticket-card][data-ticket-booking="'+CSS.escape(id)+'"]');
        const doc=card&&state().documents.find(d=>d.id===card.dataset.ticketCard);
        let draft=b;
        if(doc&&record.grant.personal&&!(b.members?.length>1)){
          try{draft=ticketBooking(b,await ticketData(doc));}catch{say('อ่านตั๋วไม่ได้ กรุณาตรวจสอบ PDF',true);}
          if(!card.isConnected||dialog.open)break;
        }
        showForm('booking',draft);break;
      }
      case 'edit-financial':{const f=state().financial.find(f=>f.id===id);if(f?.serviceTaxes!=null&&canFinance()&&(editable()||financeEditor())&&state().rotations.find(r=>r.id===f.rotationId)?.phase!=='Closed'&&state().bookings.find(b=>b.id===f.bookingId)?.status!=='Cancelled')serviceBill(f.bookingId);else if(f)showForm('financial',f);break;}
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
  let searchTimer;
  function filterTable(input){
    clearTimeout(searchTimer);
    query=input.value;
    const update=()=>{
      if(!body.contains(input)||!record)return;
      const focused=document.activeElement===input;
      const caret=input.selectionStart;
      renderBody();
      if(focused){
        const search=find('[name="fv-search"]');
        search?.focus({preventScroll:true});
        search?.setSelectionRange(caret,caret);
      }
    };
    if(query&&['planner','invoices','hotelInvoices','transportInvoices'].includes(view))
      searchTimer=setTimeout(update,120);
    else update();
  }
  root.addEventListener('compositionend',event=>{
    if(event.target.name==='fv-search')filterTable(event.target);
  });
  root.addEventListener('input',event=>{
    if (form?.kind==='booking' && event.target.closest('dialog') && ['date','time','vendor','payer','contactId','checkIn','checkOut','origin','destination','arrivalTime'].includes(event.target.name)) {
      event.target.dataset.edited='true';
      bookingRoute(event.target.form);
    }
    const key=event.target.dataset.fi;
    if(key&&invoiceEdit){
      invoiceEdit[key]=event.target.value;
      return;
    }
    if (event.target.name!=='fv-search') return;
    if(event.isComposing){clearTimeout(searchTimer);return;}
    filterTable(event.target);
  });
  root.addEventListener('dragstart',event=>{
    const row=event.target.closest('[data-passenger]');
    if(row)event.dataTransfer.setData('application/x-fvsb-movement',row.dataset.passenger);
  });
  dialog.addEventListener('close',()=>{if(!dialog.open&&form?.ticket)form=null;});
  function reviewMailTicket(ticket,index,bookingId){
    const {m,task,files,fields}=ticket;
    const file=files[index],values=fields[index];
    if(!file||!editable()||!record.grant.personal||m.rotationId!==rotationId)return;
    const doc={taskId:task.id,personId:m.personId,kind:'Personal',label:file.name,file,attachTicket:true,ticketBookingId:bookingId,ticketFields:values};
    if(!canFinance()||bookingId&&!flightInvoices(state()).some(row=>row.b.id===bookingId&&writableInvoice(row))){
      if(window.confirm('แนบตั๋วโดยไม่แก้ Invoice · '+file.name+' ให้ '+person(m.personId)?.name+' หรือไม่?'))return command('document',doc);
      return;
    }
    showCue(bookingId,m.id,{...values,ticket:doc});
  }
  function ticketBlob(file){
    const bytes=Uint8Array.from(atob(file.data),v=>v.charCodeAt(0));
    return new File([bytes],file.name,{type:/\.pdf$/i.test(file.name)?'application/pdf':/\.png$/i.test(file.name)?'image/png':'image/jpeg'});
  }
  async function importTicketMail(zone,file,task,m,mail){
    if(!file.size||file.size>3000000)return say('เลือกอีเมลไม่เกิน 3 MB',true);
    zone.inert=true;
    try{
      say('กำลังอ่านข้อมูล Travel Cue…');
      const result=mail?await api('fvsb.ticketMail',{}, {action:'fvsb.ticketMail',file:await fileBody(file,3000000)}):{files:[await fileBody(file)]};
      if(!zone.isConnected||dialog.open)return;
      const files=result.files;
      if(!files.length)return say(result.oversized?'ไฟล์ตั๋วเกิน 2 MB':'ไม่พบไฟล์แนบ PDF, JPG หรือ PNG ในอีเมล',true);
      const {readTicket}=await import('./lib/fvsb-ticket.mjs');
      const fields=[];
      for(const attachment of files){
        const pdf=await readTicket(ticketBlob(attachment)).catch(()=>({}));
        const mail=result.fields||{};
        const mismatch=['pnr','flightNo','origin','destination','date'].some(k=>mail[k]&&pdf[k]&&mail[k]!==pdf[k]);
        fields.push(mismatch?pdf:{...mail,...pdf});
      }
      if(!zone.isConnected||dialog.open)return;
      say('');
      const matches=state().bookings.filter(b=>b.rotationId===m.rotationId&&b.type==='Flight'&&b.status!=='Cancelled'&&(b.movementId===m.id||b.members?.includes(m.id)));
      const invoices=files.map((f,i)=>/invoice/i.test(f.name)||fields[i].reference&&fields[i].fare!=null?i:-1).filter(i=>i>=0);
      if(files.length===2&&invoices.length===1&&!result.oversized){
        const invoice=invoices[0],target=1-invoice;
        if(/ticket|itinerary/i.test(files[target].name)||fields[target].flightNo){
          const info=fields[invoice];
          if(['pnr','flightNo','date'].every(k=>!info[k]||!fields[target][k]||info[k]===fields[target][k])){
            for(const key of ['reference','documentDate','currency','fare','taxes','credit','bookingType'])if(info[key]!=null)fields[target][key]=info[key];
            if(matches.length<2&&/ticket|itinerary/i.test(files[target].name)&&fields[target].flightNo)return reviewMailTicket({task,m,files,fields},target,matches[0]?.id);
          }
        }
      }
      const ticket={task,m,files,fields,matches};
      if(files.length===1&&!result.oversized&&matches.length<2&&!/invoice|receipt|credit.note/i.test(files[0].name))return reviewMailTicket(ticket,0,matches[0]?.id);
      form={kind:'chooseTicket',item:{},ticket};
      dialog.innerHTML='<form class="ft-mail-select"><div class="fv-bar"><h2 id="fv-dialog-title">เลือก E-ticket · '+esc(person(m.personId)?.name)+'</h2>'+button('ปิด','close-dialog')+'</div>'+
        (result.oversized?'<p>ข้ามไฟล์ที่ใหญ่กว่า 2 MB</p>':'')+
        files.map((a,i)=>'<label><input required type="radio" name="part" value="'+i+'"><span>'+esc(a.name)+'<small>'+esc(invoiceFlight({details:fields[i],date:fields[i].date,time:fields[i].time})||fields[i].reference||'ไม่พบรายละเอียดเที่ยวบิน')+'</small></span></label>').join('')+
        (matches.length?select('flight','รายการจอง',Object.fromEntries(matches.map(b=>[b.id,invoiceFlight(b)+' · '+(b.details?.pnr||b.number)])),matches.length===1?matches[0].id:''):'')+
        '<button class="primary" type="submit">ตรวจสอบข้อมูล</button></form>';
      dialog.showModal();
    }catch(error){say(error.message,true);}
    finally{zone.inert=false;}
  }
  async function uploadTicket(zone,files){
    const task=state().tasks.find(t=>t.id===zone.dataset.ticket&&t.rotationId===rotation()?.id&&t.workflow==='Flight'&&/-ticket$/.test(t.key));
    const m=movement(task?.movementId);
    if(!m||!editable()||!record.grant.personal||saving||zone.inert||!files.length)return;
    const [file]=files;
    if(files.length!==1||!file.size||!/[.](msg|eml|pdf|png|jpe?g)$/i.test(file.name))return say('เลือกเมลหรือไฟล์ตั๋วครั้งละ 1 ไฟล์',true);
    const previous=flightTickets(state().documents,task.id);
    if(previous.length&&!window.confirm('เปลี่ยนตั๋วของ '+person(m.personId)?.name+' และลบไฟล์เดิมทั้งหมด '+previous.length+' ไฟล์เมื่อบันทึก?'))return;
    return importTicketMail(zone,file,task,m,/[.](msg|eml)$/i.test(file.name));
  }
  const uploadTarget='[data-ticket],.fv-file,[data-fv="planner-upload"],[data-planner-drop]';
  let readingWorkbook=false;
  async function previewWorkbook(files){
    if(!editable()||saving||readingWorkbook||dialog.open)return;
    if(files.length!==1||!/[.]xlsx$/i.test(files[0].name))return say('เลือกไฟล์ Excel (.xlsx) ครั้งละ 1 ไฟล์',true);
    const file=files[0];
    readingWorkbook=true;
    say('กำลังอ่านไฟล์ Excel…');
    try {
      if(!await ensureDetails())return;
      const parsed=await readFvsbSchedule(file,{includePeople:true});
      const stamp=file.name.match(/Updated\s+(\d{1,2})\s+([a-z]+)\s+(\d{4})/i);
      const timestamp=stamp?Date.parse(stamp.slice(1).join(' ')+' UTC'):NaN;
      say('');
      if(editable()&&!dialog.open)showForm('import',{people:parsed.people,months:parsed.months,source:file.name,revision:Number.isFinite(timestamp)?iso(timestamp):today});
    } catch(error) {say(error.message,true);}
    finally {readingWorkbook=false;}
  }
  root.addEventListener('dragleave',event=>{
    const zone=event.target.closest(uploadTarget);
    if(zone&&!zone.contains(event.relatedTarget))zone.classList.remove('fv-dragging');
  });
  root.addEventListener('dragover',event=>{
    const zone=event.target.closest(uploadTarget);
    if(zone&&event.dataTransfer.types.includes('Files')){
      event.preventDefault();
      if(zone.hasAttribute('data-planner-drop')&&!editable()){
        event.dataTransfer.dropEffect='none';
        return;
      }
      event.dataTransfer.dropEffect='copy';
      zone.classList.add('fv-dragging');
      return;
    }
    if(event.target.closest('[data-flight]')&&event.dataTransfer.types.includes('application/x-fvsb-movement'))event.preventDefault();
  });
  root.addEventListener('drop',async event=>{
    const zone=event.target.closest(uploadTarget);
    if(zone&&event.dataTransfer.types.includes('Files')){
      event.preventDefault();
      zone.classList.remove('fv-dragging');
      if(zone.hasAttribute('data-ticket'))await uploadTicket(zone,[...event.dataTransfer.files]);
      else await previewWorkbook([...event.dataTransfer.files]);
      return;
    }
    const flight=event.target.closest('[data-flight]')?.dataset.flight;
    const mid=event.dataTransfer.getData('application/x-fvsb-movement');
    const f=rotation()?.flights?.find(item=>item.id===flight);
    if(!mid||!f||!editable()||movement(mid)?.rotationId!==rotationId)return;
    event.preventDefault();
    const passengers=state().movements.filter(m=>m.flightId===flight&&m.active).map(m=>m.id);
    if(await command('heli',{...f,rotationId,passengers:[...passengers,mid]}))find('.fv-flights').open=true;
  });
  function queueTravel(mid,kind,fields){
    const rid=rotationId;
    queueCheck([rid,mid,kind].join(':'),()=>{
      const m=movement(mid);
      if(!m||m.rotationId!==rid)throw Error('ไม่พบรายชื่อในรอบงาน');
      const {id,personId,direction,services,exceptions}=m;
      return {action:'movement',input:{id,rotationId:rid,personId,direction,services,exceptions,...fields}};
    });
  }
  async function saveArrival(mid,flightMode,agentFlight,agentMeeting){
    const m=movement(mid);
    if(!m||saving||!editable()||m.rotationId!==rotation()?.id||m.id!==timeline.person)return;
    const {id,rotationId,personId,direction,services,exceptions}=m;
    await command('movement',{id,rotationId,personId,direction,services,exceptions,flightMode,agentFlight,agentMeeting});
  }
  root.addEventListener('change',async(event)=>{
    const element=event.target;
    if(element.dataset.noHotel){
      const m=movement(element.dataset.noHotel);
      if(!m)return;
      const noHotel=element.checked;
      if(!editable()||m.rotationId!==rotation()?.id||m.id!==timeline.person){element.checked=!!m.noHotel;return;}
      queueTravel(m.id,'hotel',{noHotel});
      return;
    }
    if(element.dataset.arrival){
      const m=movement(element.dataset.arrival);
      if(!m)return;
      if(element.value==='home'||element.value==='none'){
        const mode=element.checked?element.value:'';
        if(editable()&&m.id===timeline.person)queueTravel(m.id,'arrival',{flightMode:mode});
        return;
      }
      const panel=element.closest('.ft-arrival');
      const point=panel.querySelector('select[data-arrival]');
      const agent=panel.querySelector('input[data-arrival][value="agent"]');
      const meeting=point.value;
      const booked=agent.checked;
      const details=panel.querySelector('[data-agent-flight]')?.value;
      if(editable()&&m.id===timeline.person)queueTravel(m.id,'arrival',{flightMode:booked?'agent':meeting,
        agentFlight:booked?details:undefined,agentMeeting:booked?meeting:undefined});
      return;
    }
    if(element.name==='plannerInvoices'&&canFinance()){
      showPlannerInvoices=element.checked;renderBody();
      find('[name=plannerInvoices]')?.focus({preventScroll:true});
      return;
    }
    if(element.name==='fi-type'){invoiceType=element.value;renderBody();return;}
    if(element.name==='fi-month'){invoiceMonth=element.value;renderBody();return;}
    if(element.name==='fv-tools'&&element.value){if(!await ensureDetails())return;historyFor='';go(element.value);return;}
    if(element.closest('.fv-letter')&&composer) {
      const item=composer;
      const data=Object.fromEntries(new FormData(element.form));
      if(element.name==='medicalProfile'&&item.template==='medical'){
        const file=element.files[0];
        if(!file)return;
        if(!item.movementId)return say('เลือกลูกเรือก่อนนำเข้า',true);
        try{
          if(file.size>12000)throw Error();
          const {to,cc,company,ar,invoice}=JSON.parse(await file.text());
          if(!Array.isArray(invoice)||!invoice.length||![to,cc,company,ar,...invoice].every(x=>typeof x==='string'&&x.trim()&&!/[\r\n\t]/.test(x)))throw Error();
          if(composer!==item)return;
          if((item.draft.updatedAt||emailEdits.has(draftKey(item)))&&!window.confirm('สร้างข้อความใหม่จากข้อมูล Medical และแทนที่ข้อความในหน้านี้หรือไม่?'))return;
          const body=JSON.stringify({to,cc,company,ar,invoice});
          if(await command('mail-template',{rotationId:item.rotationId,step:item.step,template:'medical',movementId:item.movementId,to,cc,subject:'Medical profile',body})){
            emailEdits.delete(draftKey(item));
            openEmail(item.r,item.step,item.template,item.movementId,item.bookingId,true);
          }
        }catch{say('ตรวจสอบไฟล์ข้อมูล Medical JSON',true);}
        return;
      }
      if(element.name==='medicalResend'&&item.template==='medical'){
        const subject=item.draft.subject;
        item.draft.subject=element.checked?(subject.endsWith(medicalResend)?subject:subject+medicalResend):subject.replace(medicalResend,'');
        emailEdits.set(draftKey(item),{...item.draft});
        renderBody();return;
      }
      if(element.name==='kantaryMonth'&&item.hotelMonth){
        openEmail(item.r,item.step,item.template,item.movementId,undefined,false,element.value);
        find('[name=kantaryMonth]')?.focus();
        return;
      }
      if(element.name==='joiningCc'){
        const file=element.files[0];
        if(!file)return;
        try{
          if(file.size>4096)throw Error();
          const {cc}=JSON.parse(await file.text());
          if(typeof cc!=='string'||!cc.trim())throw Error();
          if(composer!==item)return;
          item.draft.cc=cc;
          emailEdits.set(draftKey(item),{...item.draft});
          renderBody();say('ตรวจสอบ Cc แล้วกดบันทึกแม่แบบเพื่อใช้กับลูกเรือประเภทเดียวกัน');
        }catch{say('ตรวจสอบไฟล์ Cc ส่วนตัว',true);}
        return;
      }
      if(element.name==='hotelProfiles'){
        const file=element.files[0];
        if(!file)return;
        try {
          if(file.size>32000)throw Error('ไฟล์ข้อมูลโรงแรมใหญ่เกินกำหนด');
          const profiles=JSON.parse(await file.text());
          if((state().hotelProfiles?.length||emailEdits.has(draftKey(item)))&&!window.confirm('แทนที่ข้อมูลโรงแรมส่วนตัวและสร้างข้อความใหม่สำหรับร่างนี้หรือไม่?'))return;
          if(await command('hotel-profiles',{profiles})){
            emailEdits.delete(draftKey(item));
            openEmail(rotation(),item.step,item.template,item.movementId,item.bookingId,true,item.hotelMonth);
          }
        }catch{say('ตรวจสอบไฟล์ข้อมูลโรงแรม JSON',true);}
        return;
      }
      if(['emailTemplate','emailMovement','emailBooking'].includes(element.name)){
        const manifest=element.name==='emailMovement'&&isCrewManifest(item.template)&&manifestFor(data.emailMovement);
        openEmail(item.r,item.step,manifest||data.emailTemplate,data.emailMovement,element.name==='emailBooking'?data.emailBooking:undefined,false,item.hotelMonth);
        find('[name="'+element.name+'"]')?.focus();
      }else if(element.name==='source'){
        const saved=(state().mailTemplates||[]).find(t=>t.id===element.value);
        if(saved) {
          if(isHotel(item.template)&&!window.confirm('แม่แบบส่วนตัวอาจมีชื่อผู้เข้าพัก วันที่ และผู้รับเดิม กรุณาตรวจสอบก่อนใช้ ต้องการแทนที่ร่างนี้หรือไม่?')){element.value=item.source||'';return;}
          if(item.outboundHotel){
            item.draft.body=saved.body;
          }else if(isCrewManifest(item.template))Object.assign(item.draft,joiningDraft(item.r.date,person(movement(item.movementId)?.personId),saved,item.template),{to:item.draft.to});
          else Object.assign(item.draft,emailValues(saved));
          if(emailTemplates[item.template]?.role==='flight')Object.assign(item.draft,flightHeaders(state(),item.r.date,item.rotationId));
          else if(item.hotelMonth){
            Object.assign(item.draft,monthlyHotel(item.hotelMonth,{},saved.body).draft);
            if(record.grant.personal){item.loadingHotel=true;void fillKantaryPhones(item,item.hotelMonth);}
          }
          else if(!item.outboundHotel)item.draft.cc=withDefaultCc(state().defaultCc,item.draft.cc);
          item.source=saved.id;emailEdits.set(draftKey(item),{...item.draft});renderBody();
        }else{
          emailEdits.delete(draftKey(item));
          openEmail(item.r,item.step,item.template,item.movementId,item.bookingId,true,item.hotelMonth);
        }
      }else if(element.type==='file'){
        const key=draftKey(item),files=mailFiles.get(key)||{};
        if(element.files[0])files[element.name]=element.files[0];else delete files[element.name];
        mailFiles.set(key,files);renderBody();
      }
      return;
    }
    if(element.dataset.stayCheck||element.hasAttribute('data-fv-check')){
      const {stayCheck:serviceCheck,fvCheck:id}=element.dataset;
      const mid=timeline.person,rid=rotationId,checked=element.checked;
      const title=element.closest('label')?.textContent;
      if(!editable()||element.disabled){element.checked=!checked;return;}
      queueCheck(id||[rid,mid,serviceCheck].join(':'),()=>{
        const task=state().tasks.find(t=>t.rotationId===rid&&(id?t.id===id:
          t.movementId===mid&&t.serviceCheck===serviceCheck&&!t.withdrawn&&!['Cancelled','Not Applicable'].includes(t.status)));
        if(!task&&id)throw Error('ไม่พบงานเดิม กรุณาตรวจสอบอีกครั้ง');
        if(!task&&!checked)return;
        const input=task||{rotationId:rid,movementId:mid,title,serviceCheck,priority:'Normal',pic:record.login};
        const status=checked?'Completed':'Not Started';
        if(task?.status!==status)return {action:'task',input:{...input,status}};
      });
      return;
    }
    if(element.hasAttribute('data-ticket-input')){
      const files=[...element.files];
      element.value='';
      await uploadTicket(element.closest('[data-ticket]'),files);
      return;
    }
    if (element.hasAttribute('data-fv-upload')) {
      const files=[...element.files];
      element.value='';
      if(files.length)await previewWorkbook(files);
    } else if (element.name==='fv-month' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(element.value)) {
      month=element.value;resetCalendar=true;renderBody();
    } else if (element.name==='fv-rotation') {
      composer=null;rotationId=element.value;chosenDay=rotation()?.date||chosenDay;month=chosenDay.slice(0,7);render();
    } else if (element.name==='fv-filter') {
      statusFilter=element.value;renderBody();find('[name="fv-filter"]')?.focus();
    } else if (element.name==='step' && form?.kind==='flow') {
      const selected=flowForRotation(form.item)[Number(element.value)];
      element.form.elements.title.value=selected.title;
      element.form.elements.note.value=selected.note;
    } else if (form?.kind==='booking' && dialog.contains(element)&&['rotationId','movementId','type'].includes(element.name)) {
      restoreBookingFields(element.form);
      if (element.name==='rotationId') dialog.querySelector('[name="movementId"]').innerHTML=opts(movementChoices(element.value),'');
      const controls=element.form.elements;
      const fields=dialog.querySelector('[data-booking-details]');
      if(element.name==='type')fields.innerHTML=bookingDetailsFields(controls.type.value,form.item);
      arrangeBooking();
    }
  });
  root.addEventListener('input',event=>{
    if(event.target.form&&event.target.name!=='fv-search')event.target.form.dataset.dirty='true';
  });
  adaptiveSync(section,pollWorkspace);
  booted.set(section,load);
  void load(targetDate);
}
