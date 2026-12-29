import {key,iso,codes} from './fv-certificates.mjs';
export const catalog=[
 ['Basic working at Height & Rescue','height'],['Basic working at Height','height'],
 ['Working at Height & Rescue (Refresher)','height'],['Rigging and Slinging Techniques (Banksman) Refresher','rig'],
 ['Scaffolding Inspection Refresher','inspector'],['API Qualified Rigger','rig'],
 ['API Qualified Crane Operator','crane'],['Occupational Safety and Health Committee (English Language)',''],
 ['Safety Supervisor Training','']
];
export const addDays=(s,n)=>new Date(Date.parse(s)+86400000*n).toISOString().slice(0,10);
export function regular(seed){
 return seed.map(([i,start,n])=>({id:'ls-'+start+'-'+i,provider:'LS Engineering',course:catalog[i][0],code:catalog[i][1],start,end:addDays(start,n-1),special:false,minimum:0,members:[],confirmed:false}));
}
export function planCrew(state,records,pairs=[],linksById=null){
 const sc=state.schedule;
 if(!sc)return [];
 const profiles=new Map(state.people.map(p=>[p.id,p]));
 const crew=new Map();
 const months=[...new Set([...sc.months,...Object.keys(sc.archivedMonths||{})])].sort().reverse();
 for(const month of months){
  for(const row of (sc.archivedMonths?.[month]||sc).people){
   const id=row.personId;
   if(!crew.has(id))crew.set(id,{id,name:row.name,position:row.position,days:{},months:[]});
   const person=crew.get(id);
   person.months.push(month);
   for(const [d,v] of Object.entries(row.entries))if(d.startsWith(month+'-'))person.days[d]=v;
  }
 }
 const dates=new Map(state.rotations.map(r=>[r.id,r.date]));
 for(const m of state.movements){
  if(m.active&&m.source==='manual'&&crew.has(m.personId)&&dates.has(m.rotationId))
   crew.get(m.personId).days[dates.get(m.rotationId)]=m.direction===state.policy.hoDirection?'HO':'HI';
 }
 // Resolve only approved aliases to the current planner ID. Never rename source records.
 const owners=new Map(),links=new Map();
 for(const p of crew.values()){
  const ids=new Set([key(p.name),key(profiles.get(p.id)?.name||'')].filter(Boolean));
  const pair=pairs.find(([primary])=>key(primary)===key(p.name));
  if(pair)ids.add(key(pair[1]));
  const matches=records.filter(r=>ids.has(key(r.name))||ids.has(key(r.sourceName||'')));
  for(const r of matches)owners.set(r,owners.has(r)?null:p.id);
  if(matches.length===1)links.set(p.id,matches);
  if(pair&&matches.length===2&&pair.every(n=>matches.some(r=>key(r.name)===key(n))))
   links.set(p.id,matches);
 }
 for(const [id,rows] of links){
  if(rows.some(r=>owners.get(r)!==id))continue;
  const cells={};
  let ambiguous=false;
  for(const r of rows)for(const [code,value] of Object.entries(r.cells)){
   if(Object.hasOwn(cells,code)&&cells[code]!==value)ambiguous=true;
   cells[code]=value;
  }
  if(!ambiguous){
   crew.get(id).cells=cells;
   linksById?.set(id,rows);
  }
 }
 return [...crew.values()];
}
export function conflict(person,s,plans){
 if(!person)return 'ไม่อยู่ใน Planner';
 if(plans.some(t=>t.id!==s.id&&t.members.includes(person.id)&&t.start<=s.end&&t.end>=s.start))return 'อบรมซ้อน';
 const entries=Object.keys(person.days).sort();
 const prior=entries.filter(d=>d<s.start).at(-1);
 const next=entries.find(d=>d>s.end);
 for(let d=s.start;d<=s.end;d=addDays(d,1)){
  if(person.days[d])return ['HO','HI'].includes(person.days[d])?'วันขึ้นหรือลงเรือ':'อยู่บนเรือ';
  if(!person.months.includes(d.slice(0,7)))return 'ไม่มีตารางเดือนนี้';
 }
 if(prior&&person.days[prior]!=='HI')return 'อยู่บนเรือ';
 if(!prior&&person.days[next]!=='HO')return 'ตรวจช่วงอยู่ฝั่ง';
 return '';
}
export function trainingHistory(plans,on){
 const rows=plans.filter(t=>t.members.length&&t.end<=on).sort((a,b)=>b.end.localeCompare(a.end)||a.course.localeCompare(b.course));
 return {completed:rows.filter(t=>t.completed),pending:rows.filter(t=>!t.completed&&t.end<on)};
}
export function prepare(input,plans,crew,id,on=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date())){
 const existing=plans.find(t=>t.id===input?.id);
 if(!input||(!existing&&input.id))throw Error('ไม่พบรอบ');
 const clean=(v,n)=>typeof v==='string'&&v.trim().length<=n&&!/[\x00-\x1f]/.test(v)?v.trim():'';
 const members=input.members;
 if(!Array.isArray(members)||members.length>150||new Set(members).size!==members.length)throw Error('ตรวจรายชื่อ');
 const s=existing?.id.startsWith('ls-')?{...existing}:{id:existing?.id||id,special:existing?.special??(input.special!==false),provider:clean(input.provider,100),course:clean(input.course,160),start:input.start,end:input.end,minimum:Number(input.minimum)};
 s.code=codes.includes(input.code)?input.code:'';
 if(!s.special)s.minimum=0;
 if(!s.course||!s.provider||!iso(s.start)||!iso(s.end)||s.start>s.end||s.end>addDays(s.start,59)||!/^20/.test(s.start))throw Error('ตรวจหลักสูตร สถาบัน และวันที่ (สูงสุด 60 วัน)');
 if(s.special&&key(s.provider)==='engineering ls')s.minimum=key(s.course)===key(catalog[8][0])?3:5;
 if(!Number.isInteger(s.minimum)||s.minimum<0||s.minimum>150)throw Error('ตรวจจำนวนขั้นต่ำ');
 if(plans.some(t=>t.id!==s.id&&key(t.course)===key(s.course)&&key(t.provider)===key(s.provider)&&t.start===s.start))throw Error('มีรอบนี้แล้ว');
 s.members=members;
 s.completed=input.completed===true;
 if(s.completed&&s.end>on)throw Error('ยังไม่ถึงวันสิ้นสุดการอบรม');
 s.confirmed=s.completed||input.confirmed===true;
 if(s.confirmed&&members.length<Math.max(1,s.minimum))throw Error('ผู้เข้าอบรมยังไม่ครบขั้นต่ำ');
 for(const pid of members){
  const reason=conflict(crew.find(p=>p.id===pid),s,plans);
  if(reason)throw Error('ตรวจรายชื่ออีกครั้ง · '+reason);
 }
 if(existing?.results){
  if(existing.course!==s.course||existing.start!==s.start||existing.end!==s.end||existing.provider!==s.provider||
     (existing.code!==s.code&&Object.values(existing.results).some(r=>r.docId))||Object.keys(existing.results).some(pid=>!members.includes(pid)))throw Error('รอบนี้มีผลรายบุคคลแล้ว ห้ามเปลี่ยนหลักสูตร วัน หรือเอาคนที่มีผลออก');
  s.results=existing.results;
 }
 return s;
}

export const resultLabels={pending:'รอยืนยันผล',passed:'ผ่าน · รอใบรับรอง',failed:'ไม่ผ่าน',absent:'ไม่ได้เข้าอบรม',certified:'ได้รับใบรับรองแล้ว'};
export function outcome(plan,pid){
 return resultLabels[plan.results?.[pid]?.status]||(plan.completed?'จบรอบ · รอยืนยันผล':plan.confirmed?'ยืนยันแล้ว':'วางแผน');
}
export function clashes(plans,crew,on){
 const people=new Map(crew.map(p=>[p.id,p]));
 return plans.flatMap(t=>t.completed||t.end<on?[]:t.members.flatMap(id=>{
  const p=people.get(id);
  if(t.results?.[id])return [];
  const reason=conflict(p,t,[]);
  return reason?[{id,plan:t.id,name:p?.name||'ไม่พบชื่อใน Planner',course:t.course,start:t.start,end:t.end,reason}]:[];
 }));
}
export function recordResult(session,input,links,on,docId){
 const {pid,status,expiry}=input;
 if(!session?.members.includes(pid)||session.end>on||!['passed','failed','absent','certified'].includes(status))throw Error('ตรวจวันจบหลักสูตร รายชื่อ และผลอบรม');
 if(session.results?.[pid]?.docId)throw Error('บันทึกใบรับรองแล้ว');
 const result={status};
 if(status==='certified'){
  if(!docId||input.verified!==true||!codes.includes(session.code)||!iso(expiry)||expiry<=session.end)throw Error('ตรวจใบรับรอง ประเภท และวันหมดอายุ');
  const rows=links.get(pid)||[];
  const owners=rows.filter(r=>Object.hasOwn(r.cells,session.code));
  const target=rows.length===1?rows[0]:owners.length===1?owners[0]:null;
  if(!target)throw Error('ไม่พบ Training Record ที่ตรงกันเพียงรายการเดียว');
  const old=target.cells[session.code];
  if(iso(old)&&old>expiry)throw Error('วันหมดอายุเดิมใหม่กว่าใบที่เลือก');
  target.cells[session.code]=expiry;
  Object.assign(result,{expiry,docId});
 }
 const results={...session.results,[pid]:result};
 return {...session,results,completed:Boolean(session.completed)||session.members.every(id=>!!results[id])};
}

export function relatedTraining(plans,person,date,code){
 if(!person)return [];
 const dates=Object.keys(person.days).filter(d=>['HO','HI'].includes(person.days[d])).sort();
 const prev=dates.filter(d=>d<date).at(-1),next=dates.find(d=>d>date);
 return plans.filter(t=>t.members.includes(person.id)&&(
  (t.start<=date&&date<=t.end)||
  (code==='HI'?t.start>date&&(!next||t.start<=next):t.end<date&&(!prev||t.end>=prev))
 )).sort((a,b)=>a.start.localeCompare(b.start));
}
