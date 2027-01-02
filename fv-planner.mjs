import {costs,costTypes,recommend} from './lib/fv-training-tools.mjs';
import {catalog,addDays,conflict,trainingHistory,clashes,outcome,resultLabels} from './lib/fv-plan.mjs';
import {courses,labels,status,iso,key} from './lib/fv-certificates.mjs';
import {outlookWebDraft} from './lib/fvsb-mail.mjs';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const btn=(k,text,cl='',attrs='')=>'<button type="button" class="'+cl+'" data-do="'+esc(k)+'" '+attrs+'>'+text+'</button>';
const opt=(v,label,value)=>'<option value="'+esc(v)+'" '+(v===value?'selected':'')+'>'+esc(label)+'</option>';
const select=(k,items,value,name)=>'<select aria-label="'+name+'" data-field="'+k+'">'+items.map(([v,t])=>opt(v,t,value)).join('')+'</select>';
const field=(name,content)=>'<label class="field">'+name+content+'</label>';
const input=(k,v,type='text',extra='')=>'<input data-field="'+k+'" type="'+type+'" value="'+esc(v)+'" '+extra+'>';
const fmt=d=>new Date(d).toLocaleDateString('en-GB',{timeZone:'UTC',day:'2-digit',month:'short'});
const span=t=>fmt(t.start)+(t.start!==t.end?' – '+fmt(t.end):'');
const ls=s=>key(s.provider)==='engineering ls';
const minimum=s=>s.special&&ls(s)?key(s.course)===key(catalog[8][0])?3:5:s.minimum;
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date());
const stages=['วางแผน','ยืนยันแล้ว','ดำเนินการแล้ว'];
const stage=t=>t.completed?2:t.confirmed?1:0;
const statusIcon=i=>'<svg class="tp-state" data-stage="'+i+'" aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'+[
 '<circle cx="8" cy="8" r="6.5"/><path d="M8 4v4l3 2"/>',
 '<path d="M2 8l4 4L14 4"/>',
 '<path d="M1 8l3 3 6-7M6 9l3 3 6-7"/>'
][i]+'</svg>';
function institute(name){
 const n=name.trim();
 if(/^MOG(?:IT|\b)/i.test(n))return ['MOGIT','teal'];
 if(/^LS\b/i.test(n))return ['LS Engineering','blue'];
 if(/^Relyon\b/i.test(n))return ['Relyon Thailand','purple'];
 return [n,'other'];
}
export function calendarView(sessions){
 const labels=new Map();
 for(const t of sessions){
  const [label,color]=institute(t.provider);
  if(!labels.has(label))labels.set(label,color==='other'?'hsl('+([...label.toLowerCase()].reduce((h,c)=>(h*31+c.codePointAt(0))%360,0))+' 68% 36%)':({teal:'#00796c',blue:'#275fc5',purple:'#8243b4'})[color]);
 }
 const tone=t=>'style="--school:'+labels.get(institute(t.provider)[0])+'"';
 const legend='<div class="legend tp-schools">'+[...labels].map(([label,color])=>'<span><i class="dot" style="background:'+color+'"></i>'+esc(label)+'</span>').join('')+'</div><div class="legend tp-stages">'+stages.map((label,i)=>'<span>'+statusIcon(i)+label+'</span>').join('')+'<span>★ รอบพิเศษ</span><span>วันเริ่มอบรม · '+sessions.length+' รอบ</span></div>';
 function day(d,selected){
  const rounds=sessions.filter(t=>t.start===d);
  const text=rounds.map(t=>[t.provider,t.course,stages[stage(t)],t.special?'รอบพิเศษ':''].filter(Boolean).join(' ')).join(', ');
  const same=rounds.length&&rounds.every(t=>institute(t.provider)[0]===institute(rounds[0].provider)[0]);
  const icons=rounds.map(t=>{
   const [label,kind]=institute(t.provider);
   const short=kind==='blue'?'LS':kind==='purple'?'Relyon':label;
   return '<i '+tone(t)+'>'+statusIcon(stage(t))+'<span>'+esc(short)+'</span></i>';
  }).join('');
  const body=Number(d.slice(-2))+(rounds.length?'<em>'+(rounds.some(t=>t.special)?'★ ':'')+rounds.length+' รอบ</em><span class="tp-marks">'+icons+'</span>':'');
  return btn('day'+d,body,'tp-day '+(rounds.length?'has':''),'aria-pressed="'+selected+'" aria-label="'+esc(fmt(d)+' '+rounds.length+' รอบ '+text)+'" '+(same?tone(rounds[0]):''));
 }
 return {legend,day,tone};
}
async function request(body){
 const r=await fetch('/api/operations'+(body?'':'?action=fvsb.trainingPlan'),body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
 const data=await r.json();
 if(!r.ok)throw Error(data.error||'เปิดตารางไม่ได้');
 return data;
}
export async function openPlanner(host){
 const token=Symbol();host.tpToken=token;
 if(!document.getElementById('fv-planner-css')){
  const link=document.createElement('link');link.id='fv-planner-css';link.rel='stylesheet';link.href='/fv-planner.css';document.head.append(link);
 }
 host.innerHTML='<div class="panel">กำลังอ่าน Monthly crew planner และ Training Record…</div>';
 let data;
 try{data=await request()}catch(e){if(host.tpToken===token)host.innerHTML='<div class="panel" role="alert">'+esc(e.message)+'</div>';return}
 if(host.tpToken!==token)return;
 const root=document.createElement('div');root.className='tp';host.replaceChildren(root);
 const sorted=()=>data.plans.filter(t=>(!provider||provider===t.provider)&&(!course||course===t.course)).sort((a,b)=>a.start.localeCompare(b.start));
 let provider='',course='',date=sorted().find(t=>t.start>=today())?.start||today(),s,dirty=false,busy=false,note='',mail=false;
 const row=id=>data.crew.find(p=>p.id===id);
 const reset=t=>{s=t?structuredClone(t):null;dirty=false;note='';mail=false};
 const choose=d=>{date=d;reset(sorted().find(t=>t.start===date))};
 const leave=()=>!dirty||confirm('ออกโดยไม่บันทึกการแก้ไขรอบนี้?');
 choose(date);
 const run=opts=>request({action:'fvsb.trainingTools',scope:data.scope,revision:data.revision,plannerRevision:data.plannerRevision,...opts});
 function money(n,c){return (n/100).toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2})+' '+c}
 function budget(){
  if(!data.finance)return '';
  const a=s.cost||{items:[0,0,0,0],currency:'THB',ref:''};
  const total=costs(a).total;
  return '<details class="tp-history tp-cost"><summary>ค่าใช้จ่ายทั้งรอบ · '+money(total,a.currency)+(a.ref?' · '+esc(a.ref):'')+'</summary><div class="tp-past"><div class="pair">'+
   costTypes.map((name,i)=>field(name,'<input type="number" data-money="'+i+'" min="0" max="10000000000" step="0.01" value="'+(a.items[i]/100).toFixed(2)+'">')).join('')+
   field('Currency',select('currency',['THB','USD','SGD','EUR','MYR'].map(x=>[x,x]),a.currency,'Currency'))+
   field('Komathi Ref.',input('ref',a.ref,'text','maxlength="100"'))+'</div><small>ยอดรวมทั้งรอบ · บันทึกพร้อมแผน</small></div></details>';
 }
 function suggestions(){
  if(!data.editable||!s.code||s.completed||s.start<today())return '';
  const list=recommend(data.crew,s,data.plans,today());
  return '<details class="tp-history"><summary>แนะนำลูกเรือ · '+list.length+' คน</summary><div class="tp-past"><small>ว่างตลอดรอบ และต้องอบรมหรือใบหมดอายุภายใน 90 วันนับจากวันเริ่ม</small>'+
    list.map(p=>btn('suggest'+p.id,'<span>'+esc(p.name)+'<small>'+esc(p.reason)+'</small></span>＋','session')).join('')+'</div></details>';
 }
 function roster(){
  return data.crew.map(p=>{
   const v=p.cells?.[s.code],why=conflict(p,s,data.plans),checked=s.members.includes(p.id);
   const cert=!s.code?'ไม่ได้ระบุประเภทใบ':!p.cells?'ไม่พบข้อมูลที่ตรงกัน':iso(v)?'หมดอายุ '+v+' · '+labels[status(v,s.start)]:labels[status(v,s.start)];
   return {p,why,checked,cert,sort:checked?'0':why?'3':iso(v)||v==='required'?'1'+(v==='required'?'':v):'2'};
  }).sort((a,b)=>a.sort.localeCompare(b.sort));
 }
 function panel(){
  if(!s)return '<h3>'+fmt(date)+'</h3><small>ไม่มีรอบเริ่มวันนี้ตามตัวกรอง</small>'+(data.editable?btn('new','＋ เปิดรอบพิเศษ','go'):'');
  const custom=!s.id?.startsWith('ls-'),rows=roster(),limit=minimum(s),errors=s.members.filter(id=>conflict(row(id),s,data.plans));
  let html='<div class="tp-row"><span class="tag '+(s.special?'warn':'regular')+'">'+(s.special?'★ Special Training':'รอบปกติ')+'</span>'+(dirty?btn('cancel','ยกเลิก'):s.completed?'<b>✓ ดำเนินการแล้ว</b>':s.confirmed?'<b>ยืนยันแล้ว</b>':'<small>วางแผน</small>')+'</div>';
  if(custom&&data.editable){
   html+=field('สถาบัน',input('provider',s.provider,'text','maxlength="100" list="tp-providers"'))+
    '<datalist id="tp-providers">'+[...new Set(['LS Engineering',...data.plans.map(t=>t.provider)])].map(n=>opt(n,n)).join('')+'</datalist>'+
    field('หลักสูตร',input('course',s.course,'text','maxlength="160" list="tp-courses"'))+
    '<datalist id="tp-courses">'+catalog.map(([n])=>opt(n,n)).join('')+'</datalist>'+
    '<div class="pair">'+field('เริ่มอบรม',input('start',s.start,'date','min="2000-01-01" max="2099-12-31"'))+field('วันสุดท้าย',input('end',s.end,'date','min="'+s.start+'" max="2099-12-31"'))+'</div>';
   if(s.special&&!ls(s))html+=field('จำนวนขั้นต่ำ',input('minimum',s.minimum,'number','min="0" max="150"'));
  }else html+='<h3>'+esc(s.course)+'</h3><div>'+esc(s.provider)+' · '+span(s)+' '+s.start.slice(0,4)+'</div>';
  html+=field('เทียบกับ Training Record',select('code',[['','ไม่ผูกใบรับรอง'],...Object.entries(courses).map(([k,v])=>[k,v[1]])],s.code,'ประเภทใบรับรอง'));
  html+=suggestions()+budget();
  html+='<div class="tp-row"><b data-summary>เลือกแล้ว '+s.members.length+(limit?' / ขั้นต่ำ '+limit:'')+' คน</b><small>ว่าง '+rows.filter(r=>!r.why).length+' คน</small></div>';
  if(errors.length)html+='<div class="tag warn">มี '+errors.length+' คนที่ต้องตรวจตารางใหม่ '+btn('remove','นำออกจากรอบ')+'</div>';
  if(s.id&&s.members.length&&!dirty)html+='<div class="tp-outcomes"><b>ผลรายบุคคล</b>'+s.members.map((id,i)=>{
   const result=s.results?.[id];
   const label=esc(outcome(s,id));
   const action=result?.docId?'<a href="/api/operations?action=fvsb.trainingFile&amp;id='+esc(result.docId)+'">ใบรับรอง · '+esc(result.expiry)+'</a>'+(data.editable&&data.drive?btn('sync'+i,'ซิงก์ Drive'):''):
    data.editable&&s.end<=today()?btn('result'+i,result?.status==='passed'?'แนบใบรับรอง / แก้ไข':'บันทึกผล'):'';
   return '<div class="tp-row"><span>'+esc(row(id)?.name||'ไม่พบชื่อใน Planner')+'<small>'+label+'</small></span>'+action+'</div>';
  }).join('')+'</div>';
  html+='<input aria-label="ค้นหาลูกเรือ" placeholder="ค้นหาชื่อหรือตำแหน่ง" data-find><div class="people">'+rows.map(({p,why,checked,cert})=>'<label class="person"><input type="checkbox" data-id="'+esc(p.id)+'" '+(checked?'checked ':'')+(why&&!checked||!data.editable?'disabled':'')+'><span><b>'+esc(p.name)+'</b><small>'+esc(p.position)+'</small><small>'+esc(cert)+'</small></span><i>'+esc(why)+'</i></label>').join('')+'</div>';
  if(data.editable)html+=field('สถานะรอบ',select('confirmed',[['no','วางแผน / รอสถาบันยืนยัน'],['yes','สถาบันยืนยันแล้ว'],...(s.end<=today()?[['done','ดำเนินการแล้ว']]:[])],s.completed?'done':s.confirmed?'yes':'no','สถานะรอบ'));
  html+='<div role="status" class="tag '+(note==='บันทึกแล้ว'?'regular':'warn')+'" '+(note?'':'hidden')+'>'+esc(note)+'</div><div class="tp-row">'+btn('mail',mail?'ปิดร่าง':'Compose Email','',!s.members.length||errors.length?'disabled':'')+(data.editable?btn('save',busy?'กำลังบันทึก…':'บันทึกแผน','go',busy?'disabled':''):'')+'</div>';
  if(mail){
   const body='Dear Training Team,\n\nKindly confirm availability and fees for '+s.course+' on '+s.start+(s.end!==s.start?' to '+s.end:'')+' for the following personnel.\n\n'+s.members.map((pid,i)=>(i+1)+'. '+row(pid)?.name).join('\n')+'\n\nThank you.';
   html+=field('To','<input type="email" data-to placeholder="อีเมลสถาบัน">')+field('Subject','<input data-sub value="'+esc('FVSB / '+(s.special?'Special training request':'Training booking')+' / '+s.course)+'">')+field('ข้อความ','<textarea rows="9" data-body>'+esc(body)+'</textarea>')+btn('outlook','เปิดร่างใน Outlook Web');
  }
  return html;
 }
 function alerts(){
  const list=clashes(data.plans,data.crew,today());
  if(!list.length)return '';
  return '<details open class="tp-history tp-alert"><summary>ตรวจตารางอบรม · '+list.length+' รายการ</summary><div class="tp-past">'+
   list.map(x=>btn('history'+x.plan,'<span><b>'+esc(x.name)+'</b> · '+esc(x.course)+'<small>'+esc(x.start)+' – '+esc(x.end)+'</small></span><span>'+esc(x.reason)+' ›</span>','session')).join('')+'</div></details>';
 }
 function resultEditor(pid){
  const p=row(pid);
  if(!p||dirty||!s.id||!data.editable||s.end>today()||s.results?.[pid]?.docId)return;
  const dialog=document.createElement('dialog');
  dialog.className='tp-result';
  const choices=['passed','absent','failed',...(s.code&&p.cells?['certified']:[])];
  dialog.innerHTML='<form><h3>'+esc(p.name)+'</h3><small>'+esc(s.course)+' · '+esc(s.end)+'</small>'+
   field('ผลอบรม',select('outcome',[['','เลือกผลอบรม'],...choices.map(k=>[k,k==='certified'?'ผ่านและได้รับใบรับรอง':resultLabels[k]])],s.results?.[pid]?.status||'','ผลอบรม'))+
   (choices.includes('certified')?'':'<small>ต้องผูกประเภทใบรับรองและจับคู่ Training Record ก่อนแนบไฟล์</small>')+
   '<fieldset hidden disabled><b>'+esc(courses[s.code]?.[1])+'</b><small>ค่าเดิมใน Training Record · '+esc(p.cells?.[s.code]||'—')+'</small>'+
   field('ใบรับรอง PDF, PNG หรือ JPG ไม่เกิน 2 MB','<input required type="file" accept=".pdf,.jpg,.jpeg,.png">')+
   field('วันหมดอายุตามใบรับรอง','<input required type="date" min="'+addDays(s.end,1)+'">')+
   '<label><input required type="checkbox"> ตรวจชื่อ หลักสูตร และวันหมดอายุแล้ว ยืนยันอัปเดต Training Record ของบัญชีนี้</label></fieldset>'+
   '<div role="alert"></div><div class="tp-row"><button type="button">ยกเลิก</button><button class="go" type="submit">บันทึกผล</button></div></form>';
  root.append(dialog);
  const q=x=>dialog.querySelector(x),form=q('form'),type=q('select'),fields=q('fieldset');
  type.required=true;
  type.onchange=()=>{fields.hidden=fields.disabled=type.value!=='certified'};
  type.onchange();
  q('button').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  dialog.oncancel=e=>{if(busy)e.preventDefault()};
  form.onsubmit=async e=>{
   e.preventDefault();
   if(busy)return;
   const {scope,revision,plannerRevision,trainingRevision}=data;
   const body={action:'fvsb.saveTrainingResult',scope,revision,plannerRevision,trainingRevision,sessionId:s.id,pid,status:type.value};
   busy=true;
   try{
    if(body.status==='certified'){
     const file=q('[type=file]').files[0];
     if(!file||file.size>2097152)throw Error('กรุณาเลือกไฟล์ไม่เกิน 2 MB');
     dialog.querySelectorAll('button,select,input').forEach(el=>el.disabled=true);
     body.expiry=q('[type=date]').value;
     body.verified=q('[type=checkbox]').checked;
     body.file={name:file.name,data:await new Promise((resolve,reject)=>{
      const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('อ่านไฟล์ไม่ได้'));reader.readAsDataURL(file);
     })};
    }
    dialog.querySelectorAll('button,select,input').forEach(el=>el.disabled=true);
    data=await request(body);
    reset(data.plans.find(t=>t.id===data.selected));note=data.sync?.pending?'บันทึกแล้ว · รอซิงก์ Drive':data.sync?.fileId?'บันทึกและซิงก์ Drive แล้ว':'บันทึกแล้ว';dialog.close();busy=false;draw();
   }catch(err){q('[role=alert]').textContent=err.message;dialog.querySelectorAll('button,select,input').forEach(el=>el.disabled=false)}
   finally{busy=false}
  };
  dialog.showModal();
 }
 function history(){
  const {completed,pending}=trainingHistory(sorted(),today());
  const item=t=>btn('history'+t.id,
   '<span><b>'+(t.special?'★ ':'')+esc(t.course)+'</b><small>'+esc(t.provider)+' · '+esc(t.start)+' ถึง '+esc(t.end)+'</small>'+
   '<span>'+t.members.map(id=>esc(row(id)?.name||'ไม่พบชื่อใน Planner')).join(' · ')+'</span></span>'+
   '<span class="tag '+(t.completed?'regular':'warn')+'">'+t.members.length+' คน ›</span>','session');
  return '<details class="tp-history" '+((root.querySelector('.tp-history')?.open??completed.length)?'open':'')+'><summary>หลักสูตรที่ดำเนินการแล้ว · '+completed.length+' รอบ'+(pending.length?' <small>รอยืนยันผล '+pending.length+' รอบ</small>':'')+'</summary>'+
   '<div class="tp-past"><small>ทุกเดือน · ตามตัวกรองสถาบันและหลักสูตร</small>'+
   (completed.map(item).join('')||'<span>ยังไม่มีรอบที่บันทึกว่าดำเนินการแล้ว</span>')+
   (pending.length?'<b>ผ่านวันอบรมแล้ว · รอยืนยันผล</b>'+pending.map(item).join(''):'')+'</div></details>';
 }
 let drawnSession;
 function draw(){
  const retainedCost=s&&drawnSession===s&&dirty?root.querySelector('.tp-cost'):null;
  drawnSession=s;
  const month=date.slice(0,7),first=month+'-01',sessions=sorted().filter(t=>t.start.startsWith(month)),dayList=sessions.filter(t=>t.start===date);
  const filter=(k,label,v)=>select(k,[['',label],...[...new Set(data.plans.map(t=>t[k]))].map(x=>[x,x])],v,label);
  let cal=['จ','อ','พ','พฤ','ศ','ส','อา'].map(x=>'<span>'+x+'</span>').join('')+'<div></div>'.repeat((new Date(first).getUTCDay()+6)%7);
  const calendar=calendarView(sessions);
  for(let d=first;d.startsWith(month);d=addDays(d,1))cal+=calendar.day(d,d===date);
  root.innerHTML='<div class="tp-top"><div><h2>Training Planner</h2><small>Planner '+esc(data.source||'ไม่มีข้อมูล')+' · '+data.crew.length+' คน · Training Record '+data.crew.filter(p=>p.cells).length+'/'+data.crew.length+' คน</small></div><div class="tp-tools">'+(data.drive?'<a target="_blank" rel="noopener" href="https://drive.google.com/drive/folders/'+esc(data.drive)+'">Certificates ↗</a>':'')+(data.editable?btn('upload','นำเข้าตาราง'):'')+btn('refresh','โหลดใหม่')+(data.editable?btn('standard','＋ รอบปกติ')+btn('new','＋ Special Training','go'):'')+'</div></div>'+alerts()+history()+'<div class="tp-layout"><div class="tp-main"><div class="tp-row"><h3>ปฏิทินหลักสูตร</h3><div class="tp-tools">'+btn('prev','‹','','aria-label="เดือนก่อน"')+input('month',month,'month','class="tp-month" min="2000-01" max="2099-12" aria-label="เดือน"')+btn('next','›','','aria-label="เดือนถัดไป"')+'</div></div><div class="tp-tools">'+filter('provider','ทุกสถาบัน',provider)+filter('course','ทุกหลักสูตร',course)+'</div>'+calendar.legend+'<div class="tp-cal">'+cal+'</div><div class="tp-row"><b>'+fmt(date)+' '+date.slice(0,4)+'</b><small>'+dayList.length+' รอบ</small></div>'+dayList.map(t=>btn('pick'+t.id,'<span>'+statusIcon(stage(t))+(t.special?'★ ':'')+esc(t.course)+'<small>'+esc(t.provider)+' · '+span(t)+' · '+(t.completed?'✓ ดำเนินการแล้ว':t.confirmed?'ยืนยันแล้ว':'วางแผน')+'</small></span><span>'+t.members.length+' คน</span>','session',calendar.tone(t)+' aria-pressed="'+(s?.id===t.id)+'"')).join('')+'</div><div class="tp-side">'+panel()+'</div></div><div class="tp-note">ตรวจวันว่างจาก Monthly crew planner · สถานะใบรับรองเทียบวันเริ่มอบรม · วันหมดอายุจะอัปเดตเมื่อยืนยันใบรับรองรายคน</div>';
  if(retainedCost){
   retainedCost.querySelectorAll('input,select').forEach(el=>el.disabled=busy);
   root.querySelector('.tp-cost')?.replaceWith(retainedCost);
  }
  const main=root.querySelector('.tp-main');
  main.onchange=e=>{
   const {value,dataset}=e.target;if(!value&&dataset.field==='month'||!e.target.validity.valid||!leave())return draw();
   if(dataset.field==='provider')provider=value;
   if(dataset.field==='course')course=value;
   const m=dataset.field==='month'?value:month;
   choose(sorted().find(t=>t.start.startsWith(m))?.start||m+'-01');draw();
  };
  if(busy)root.querySelectorAll('button,input,select,textarea').forEach(el=>el.disabled=true);
 }
 root.oninput=e=>{
  const el=e.target;
  if(el.closest('.tp-cost')&&s&&data.finance&&data.editable){
   const box=el.closest('.tp-cost');
   const items=[...box.querySelectorAll('[data-money]')].map(x=>x.validity.valid?Math.round(Number(x.value)*100):-1);
   const currency=box.querySelector('select').value,ref=box.querySelector('[data-field=ref]').value;
   dirty=true;note='';
   const status=root.querySelector('.tp-side [role=status]');
   if(status)status.hidden=true;
   if(items.some(x=>x<0)){
    box.querySelector('summary').textContent='ตรวจยอดเงิน · กรอกจำนวนตั้งแต่ 0 และทศนิยมไม่เกิน 2 ตำแหน่ง';
    return;
   }
   s.cost={items,currency,ref};
   box.querySelector('summary').textContent='ค่าใช้จ่ายทั้งรอบ · '+money(costs(s.cost).total,currency);
   return;
  }
  if(e.target.hasAttribute('data-find'))root.querySelectorAll('.person').forEach(el=>el.style.display=el.textContent.toLowerCase().includes(e.target.value.trim().toLowerCase())?'':'none');
 };
 root.onchange=e=>{
  const el=e.target;if(el.closest('.tp-cost'))return;if(!el.closest('.tp-side')||!s)return;
  const k=el.dataset.field,id=el.dataset.id;
  if(!k&&!id)return;
  const list=root.querySelector('.people'),scroll=list.scrollTop,search=root.querySelector('[data-find]').value;
  if(id)s.members=el.checked?[...s.members,id]:s.members.filter(i=>i!==id);
  if(k){
   if(!el.validity.valid||(['start','end'].includes(k)&&!iso(el.value)))return draw();
   if(k==='confirmed'){
    s.completed=el.value==='done';
    s.confirmed=s.completed||el.value==='yes';
   }else s[k]=k==='minimum'?Number(el.value):el.value;
   if(k==='course')s.code=catalog.find(([name])=>name===el.value)?.[1]||'';
   if(k==='start'){if(s.end<s.start)s.end=s.start;date=s.start}
  }
  if(s.end>today())s.completed=false;
  dirty=true;note='';mail=false;
  if(['provider','course','minimum'].includes(k)){
   const side=root.querySelector('.tp-side');
   const old=side.querySelector('[data-field="minimum"]')?.parentElement;
   if(s.special&&!ls(s)&&!old)side.querySelector('[data-field="code"]').parentElement.insertAdjacentHTML('beforebegin',field('จำนวนขั้นต่ำ',input('minimum',s.minimum,'number','min="0" max="150"')));
   if(ls(s)&&old)old.remove();
   side.querySelector('[data-field="code"]').value=s.code;

   const summary=side.querySelector('[data-summary]');
   if(summary)summary.textContent='เลือกแล้ว '+s.members.length+(minimum(s)?' / ขั้นต่ำ '+minimum(s):'')+' คน';
   const temp=document.createElement('div');temp.innerHTML=panel();
   side.querySelector('.people').replaceChildren(...temp.querySelector('.people').childNodes);
  }else draw();
  const find=root.querySelector('[data-find]');find.value=search;find.dispatchEvent(new Event('input',{bubbles:true}));root.querySelector('.people').scrollTop=scroll;
 };
 root.onclick=async e=>{
  const k=e.target.closest('button')?.dataset.do;if(!k||busy)return;
  if(k==='upload'&&leave()){
   const {importDialog}=await import('./fv-session-import.mjs');
   return importDialog(root,data,run,next=>{data=next;provider=course='';reset(data.plans.find(t=>t.id===data.selected));date=s.start;note='นำเข้ารอบแล้ว';draw()});
  }
  if(k==='upload')return;
  if(k.startsWith('suggest')){
   const id=k.slice(7);
   if(recommend(data.crew,s,data.plans,today()).some(p=>p.id===id)){s.members.push(id);dirty=true;mail=false;draw()}
   return;
  }
  if(k.startsWith('sync')){
   const id=s.results?.[s.members[Number(k.slice(4))]]?.docId;
   if(!id)return;
   busy=true;
   try{const result=await run({op:'driveSync',id});alert(result.fileId?'ซิงก์ใบรับรองแล้ว':'รอเชื่อม Drive')}catch(e){alert(e.message)}finally{busy=false}
   return;
  }
  if(k.startsWith('result'))return resultEditor(s.members[Number(k.slice(6))]);
  if(k==='outlook'){
   try{
    const body=root.querySelector('[data-body]').value;
    const {url,paste}=outlookWebDraft('training',{to:root.querySelector('[data-to]').value,subject:root.querySelector('[data-sub]').value,body});
    if(paste)alert('ข้อความยาว กรุณาคัดลอกข้อความไปวางใน Outlook');
    window.open(url,'_blank','noopener,noreferrer');
   }catch(err){alert(err.message)}return;
  }
  if(k==='save'){
   const invalid=root.querySelector('.tp-cost input:invalid');
   if(invalid){invalid.closest('details').open=true;invalid.reportValidity();return}
   busy=true;note='';draw();
   try{
    const {scope,revision,plannerRevision}=data;
    data=await request({action:'fvsb.saveTrainingPlan',scope,revision,plannerRevision,session:s});
    date=s.start;provider='';course='';reset(data.plans.find(t=>t.id===data.selected));note='บันทึกแล้ว';
   }catch(err){note=err.message}finally{busy=false;draw()}return;
  }
  if(k==='mail')mail=!mail;
  else if(k==='remove'){s.members=s.members.filter(id=>!conflict(row(id),s,data.plans));dirty=true;mail=false}
  else if(k==='cancel')choose(date);
  else{
   if(!leave())return;
   if(k==='refresh')return openPlanner(host);
   if(k==='new'||k==='standard'){
    const courseName=course||s?.course||catalog[5][0];
    reset({start:date,end:date,provider:provider||s?.provider||'LS Engineering',course:courseName,code:catalog.find(x=>x[0]===courseName)?.[1]||'',minimum:0,special:k==='new',confirmed:false,members:[]});dirty=true;
   }
   if(k.startsWith('history')){
    const past=data.plans.find(t=>t.id===k.slice(7));
    if(!past)return;
    provider='';course='';date=past.start;reset(past);root.querySelector('.tp-history').open=false;
   }
   if(k.startsWith('day'))choose(k.slice(3));
   if(k.startsWith('pick'))reset(data.plans.find(t=>t.id===k.slice(4)));
   if(k==='next'||k==='prev'){
    const m=addDays(date.slice(0,7)+'-01',k==='next'?31:-1).slice(0,7);
    if(m>='2000-01'&&m<='2099-12')choose(sorted().find(t=>t.start.startsWith(m))?.start||m+'-01');
   }
  }
  draw();
  if(k.startsWith('history'))root.querySelector('.tp-side').scrollIntoView({block:'nearest'});
  else if(root.clientWidth<831&&s&&(k==='new'||k==='standard'||k.startsWith('pick')))root.querySelector('.tp-side').scrollIntoView({block:'start'});
 };
 draw();
}
