import {flowForRotation,phases,readiness,readinessForList} from './fvsb-model.mjs';

export const trackedServices=['Flight','Hotel','Transportation'];
const shortTitles=['รับ Crew List','สร้างรอบ','ตรวจรายชื่อ','สร้าง Checklist','จัดบริการ','ตรวจความพร้อม','ขึ้น–ลงเรือ','กระทบยอด','ปิดรอบ'];
const inactive=t=>['Cancelled','Not Applicable'].includes(t.status);
const complete=t=>['Completed','Confirmed'].includes(t.status);

function taskStep(t) {
  const code=t.key?.split(':').at(-1);
  if (['prep-inbound','prep-outbound'].includes(code)) return 0;
  if (code==='prep-date') return 1;
  if (['prep-owner','prep-services'].includes(code) || t.customChecklist) return 3;
  if (t.workflow==='Preparation' || t.nationalityReview || code==='roster') return 2;
  if (t.workflow==='Final Check' || code==='prep-captain' || t.compliance) return 5;
  return 4;
}

const eligible=(r,m)=>!['Standby','No-show'].includes(m.outcome)&&(!r.flights?.length||!!m.flightId);

// Calendar badges need the same readiness gate but no service cards or full workflow.
export function calendarRows(s){
  const gate=readinessForList(s),tasks=new Map(s.tasks.map(t=>[t.id,t]));
  const rows=new Map();
  for(const m of s.movements){
    if(!m.active)continue;
    if(!rows.has(m.rotationId))rows.set(m.rotationId,[]);
    rows.get(m.rotationId).push(m);
  }
  return r=>{
    const blocked=new Set();
    for(const id of gate(r.id).pending){
      const t=tasks.get(id);
      if(t&&!t.withdrawn)blocked.add(t.movementId);
    }
    return (rows.get(r.id)||[]).map(m=>({m,ready:!blocked.has(m.id)&&eligible(r,m)}));
  };
}

export function rotationTimeline(s,r) {
  const gate=readiness(s,r.id);
  const pending=new Set(gate.pending);
  const tasks=s.tasks.filter(t=>t.rotationId===r.id && !t.withdrawn && (!inactive(t)||pending.has(t.id)));
  const bookings=s.bookings.filter(b=>b.rotationId===r.id && b.status!=='Cancelled');
  const done=t=>complete(t) && !pending.has(t.id);
  const rows=s.movements.filter(m=>m.active && m.rotationId===r.id).map(m=>{
    const own=tasks.filter(t=>t.movementId===m.id);
    const remaining=own.filter(t=>pending.has(t.id));
    const services=trackedServices.map(type=>{
      const related=own.filter(t=>t.service===type || (!t.service && t.workflow===type));
      const records=bookings.filter(b=>(b.movementId===m.id||b.members?.includes(m.id)) && b.type===type);
      const open=related.filter(t=>!done(t));
      const waiting=records.some(b=>!complete(b)) || open.some(t=>t.mandatory);
      const label=waiting ? open.some(t=>t.requiresAttachment && type==='Flight')?'รอ E-ticket':'รอยืนยัน'
        : records.length || related.some(t=>t.service===type && done(t))?'ยืนยันแล้ว':related.length?'รอติดตาม':'—';
      return {type,related,records,label,waiting};
    });
    return {m,person:s.people.find(p=>p.id===m.personId),remaining,services,ready:remaining.length===0&&eligible(r,m),
      code:s.policy.hoDirection===m.direction?'HO':'HI'};
  });
  const phase=phases.indexOf(r.phase);
  const groups=flowForRotation(r).map((step,i)=>{
    const items=tasks.filter(t=>taskStep(t)===i || (i===5 && pending.has(t.id)));
    items.sort((a,b)=>Number(done(a))-Number(done(b)) || Number(pending.has(b.id))-Number(pending.has(a.id)));
    return {...step,short:r.flowSteps?.[i]?.title || shortTitles[i],items,done:items.filter(done).length};
  });
  const progress=groups.map(g=>g.items.length===g.done);
  const ledger=s.financial.filter(f=>f.rotationId===r.id);
  const balanced=(ledger.length>0||r.review?.zero) && ledger.every(f=>f.status==='Reconciled') &&
    bookings.every(b=>!b.cost || ledger.some(f=>f.bookingId===b.id));
  const reached=[
    progress[0] && Boolean(rows.some(row=>row.m.source==='excel') || r.intake?.inbound || r.intake?.outbound || groups[0].items.length || phase>0),
    progress[1],rows.length>0 && progress[2],Boolean(r.detailedWorkflow) && progress[3],
    progress[4] && phase>=2,phase>=3 && gate.ready,phase>=4,phase>=5 && balanced,phase===6
  ];
  if (phase>=4) reached.fill(true,0,7);
  if (phase===6) reached.fill(true);
  const current=reached.indexOf(false);
  groups.forEach((g,i)=>{g.status=reached[i]?'done':i===current?'active':'later';});
  return {groups,rows,gate,done,current:current<0?8:current,shared:tasks.filter(t=>!t.movementId && pending.has(t.id))};
}
