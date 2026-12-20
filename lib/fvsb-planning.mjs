const normalize=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu,'');
export const aliasKey=row=>normalize(row.name)+'|'+normalize(row.company);
const bangkokDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'});
export function plannerUploadDue(revisions,on){
  if(![1,4].includes(new Date(on).getUTCDay()))return false;
  // Use the server's successful import time, independent of the date in the filename.
  const last=revisions?.at(-1)?.at;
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
  if(!['partial','full'].includes(input.mode)||!Array.isArray(input.people)||!input.people.length||!Array.isArray(input.months))fail('Choose import mode and workbook');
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
