const normalize=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu,'');
export const aliasKey=row=>normalize(row.name)+'|'+normalize(row.company);
const bangkokDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'});
export function plannerUploadDue(revisions,on){
  if(![1,4].includes(new Date(on).getUTCDay()))return false;
  // Use the server's successful import time, independent of the date in the filename.
  const last=revisions?.findLast(r=>!r.hoReview)?.at;
  return !Number.isFinite(Date.parse(last))||bangkokDay.format(new Date(last))!==on;
}

export function candidates(s,row) {
  const key=aliasKey(row);
  return s.people.filter(p=>aliasKey(p)===key || p.aliases?.includes(key));
}
export function ordinal(n) {
  return n+([11,12,13].includes(n%100)?'th':({1:'st',2:'nd',3:'rd'})[n%10]||'th');
}
export function plannerNumbers(s) {
  const active=new Set(s.movements.filter(m=>m.active||m.outcome).map(m=>m.rotationId));
  const years=new Map(), numbers=new Map();
  for(const r of [...s.rotations].sort((a,b)=>a.date.localeCompare(b.date))){
    if(!active.has(r.id)&&!r.publishedNumber)continue;
    const y=r.date.slice(0,4),n=(years.get(y)||0)+1;
    years.set(y,n);
    numbers.set(r.id,{number:r.publishedNumber||n,planned:n,conflict:!!r.publishedNumber&&n!==r.publishedNumber});
  }
  return numbers;
}

// Only supplied cells are overwritten by a partial update. Full replaces the selected dates.
export function mergeRoster(s,input,fail){
  const review=input.hoReview===true&&input.mode==='partial';
  if(!['partial','full'].includes(input.mode)||!Array.isArray(input.people)||(!input.people.length&&!review)||!Array.isArray(input.months))fail('Choose import mode and workbook');
  if(input.hoReview&&(!review||input.people.length||!s.schedule||input.source!==s.schedule.source||input.revision!==s.schedule.revision))fail('Reload planner');
  const {from,to}=input;
  if(from>to||![from,to].every(d=>/^20\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d&&input.months.includes(d.slice(0,7))))fail('Check date range');
  const months=input.months.filter(m=>m>=from.slice(0,7)&&m<=to.slice(0,7));
  const inside=d=>d>=from&&d<=to&&months.includes(d.slice(0,7));
  const locked=new Set(s.rotations.filter(r=>r.partial||['Executed','Reconciliation','Closed'].includes(r.phase)).map(r=>r.date));
  const rows=new Map();
  for(const month of months){
    for(const old of s.schedule?.archivedMonths?.[month]?.people||s.schedule?.people||[]){
      const keep=rows.get(old.personId)||{...old,entries:{}};
      for(const [d,v] of Object.entries(old.entries))if(d.startsWith(month)&&(!inside(d)||locked.has(d)||input.mode==='partial'))keep.entries[d]=v;
      rows.set(old.personId,keep);
    }
  }
  const used=new Set();
  for(const row of input.people){
    if(!row||typeof row.name!=='string'||!row.entries||typeof row.entries!=='object')fail('Check workbook row');
    const matches=candidates(s,row);
    const p=row.crewId?s.people.find(p=>p.id===row.crewId):matches.length===1?matches[0]:null;
    if(row.crewId&&!p||!p&&matches.length>1)fail('Confirm crew identity: '+row.name);
    if(p&&matches.some(other=>other.id!==p.id))fail('Conflicting crew identity: '+row.name);
    const id=p?.id||aliasKey(row);
    if(used.has(id))fail('Duplicate crew: '+row.name);
    used.add(id);
    if(p&&aliasKey(p)!==aliasKey(row))p.aliases=[...new Set([...(p.aliases||[]),aliasKey(row)])];
    const entries=rows.get(id)?.entries||{};
    for(const [d,v] of Object.entries(row.entries||{})){
      if(!inside(d)||locked.has(d))continue;
      if(v===null)delete entries[d];else entries[d]=v;
    }
    rows.set(id,{...row,personId:p?.id,name:p?.name||row.name,company:p?.company??row.company,entries});
  }
  return {...input,months,people:[...rows.values()].filter(r=>Object.keys(r.entries).length||used.has(r.personId||aliasKey(r)))};
}
// An HO without an intervening HI is a candidate, never proof of a move.
export function duplicateHO(state,merged,now){
  const today=bangkokDay.format(new Date(now));
  const rotations=new Map(state.rotations.map(r=>[r.id,r.date]));
  const locked=new Set(state.rotations.filter(r=>r.partial||['Executed','Reconciliation','Closed'].includes(r.phase)).map(r=>r.date));
  const protectedDays=new Map();
  for(const m of state.movements){
    if(m.source==='manual'&&m.active||m.executed||m.replacement||m.outcome&&m.outcome!=='Scheduled'){
      if(!protectedDays.has(m.personId))protectedDays.set(m.personId,new Set());
      protectedDays.get(m.personId).add(rotations.get(m.rotationId));
    }
  }
  const pairs=[];
  for(const row of merged.people){
    let from='';
    const guard=protectedDays.get(row.personId);
    for(const to of Object.keys(row.entries).sort()){
      const v=row.entries[to];
      if(to<today||to<merged.from||to>merged.to)continue;
      if(v==='HI'){from='';continue}
      if(v!=='HO')continue;
      if(from){
        const blocked=[...locked,...(guard||[])].some(d=>d>=from&&d<=to)||
          merged.months.indexOf(to.slice(0,7))-merged.months.indexOf(from.slice(0,7))!==
          (Number(to.slice(0,4))-Number(from.slice(0,4)))*12+Number(to.slice(5,7))-Number(from.slice(5,7));
        pairs.push({key:JSON.stringify([row.personId||aliasKey(row),from,to]),name:row.name,from,to,blocked,row});
      }
      from=to;
    }
  }
  return pairs;
}

export function resolveHO(state,merged,now,fail){
  if(!merged.hoMoves&&!merged.hoReview)return [];
  const keys=merged.hoMoves;
  if(!Array.isArray(keys)||!keys.length||new Set(keys).size!==keys.length)fail('ตรวจรายการย้าย HO');
  const candidates=new Map(duplicateHO(state,merged,now).map(p=>[p.key,p]));
  const moves=keys.map(k=>candidates.get(k));
  if(moves.some(p=>!p||p.blocked))fail('รอบเปลี่ยนหรือถูกล็อก กรุณาตรวจ HO ใหม่');
  for(const {row,from,to} of moves){
    for(const d of Object.keys(row.entries)){
      if(d===from||d>from&&d<to&&typeof row.entries[d]==='number')delete row.entries[d];
    }
  }
  return moves.map(({row,from,to})=>{
    while(!row.entries[to])to=moves.find(m=>m.row===row&&m.from===to).to;
    return {personId:row.personId,from,to};
  });
}

export function rosterDiff(before,after){
  const index=s=>new Map(s.movements.filter(m=>m.active).map(m=>[m.id,m]));
  const prev=index(before),next=index(after);
  const removed=[...prev.values()].filter(m=>!next.has(m.id));
  const added=[...next.values()].filter(m=>!prev.has(m.id));
  return {added,removed,unchanged:[...next.keys()].filter(id=>prev.has(id)).length,
    affected:before.bookings.filter(b=>b.status!=='Cancelled'&&removed.some(m=>m.id===b.movementId||b.members?.includes(m.id)))};
}
export function allocate(amount,ids,mode,custom=[]){
  if(mode==='Shared'||!ids.length)return [];
  const values=mode==='Custom'?custom:ids.map((_,i)=>Math.floor(amount/ids.length)+(i<amount%ids.length?1:0));
  if(values.length!==ids.length||values.some(v=>!Number.isSafeInteger(v)||v<0)||values.reduce((a,b)=>a+b,0)!==amount)throw new RangeError('Allocation must equal total');
  return ids.map((movementId,i)=>({movementId,amount:values[i]}));
}

export function plannerWindow(workbook,month,today,fullMonth=false,extendFromToday=false){
  const rolling=!fullMonth&&today.startsWith(month+'-');
  const start=rolling?today:month+'-01';
  const count=rolling?20:new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).getUTCDate();
  const past=extendFromToday&&fullMonth&&today.startsWith(month+"-")?Number(today.slice(-2))-1:0;
  const range=Array.from({length:count+past},(_,i)=>new Date(Date.parse(start)+i*86400000).toISOString().slice(0,10));
  const months=[...new Set(range.map(d=>d.slice(0,7)))];
  const visible=new Set(range),people=new Map(),changes={},missing=[];
  for(const key of months){
    const schedule=workbook.archivedMonths?.[key]||workbook;
    if(schedule===workbook&&!workbook.months.includes(key)){missing.push(key);continue;}
    for(const row of schedule.people){
      if(!people.has(row.personId))people.set(row.personId,{...row,entries:{}});
      const entries=people.get(row.personId).entries;
      for(const day of range)if(day.startsWith(key)&&Object.hasOwn(row.entries,day))entries[day]=row.entries[day];
    }
    for(const [id,delta] of Object.entries(schedule.changes?.[key]||{})){
      for(const [day,previous] of Object.entries(delta)){
        if(visible.has(day)&&day.startsWith(key))(changes[id]??={})[day]=previous;
      }
    }
  }
  return {range,people:[...people.values()],changes,missing,rolling};
}
