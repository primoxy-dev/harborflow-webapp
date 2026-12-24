// Only compare days covered by the confirmed import. A missing month is
// not evidence that an earlier hotel reservation was cancelled.
export function hoChanges(previous, current, today, {from, to} = {}) {
  const changes = new Map();
  for (const month of current.months) {
    if (month < today.slice(0,7)) continue;
    const prior = previous?.archivedMonths?.[month] ?? previous;
    const before = new Map((prior?.people ?? []).map(row => [row.personId,row]));
    const after = new Map(current.people.map(row => [row.personId,row]));
    for (const id of new Set([...before.keys(),...after.keys()])) {
      const oldRow = before.get(id), row = after.get(id);
      const a = oldRow?.entries ?? {}, b = row?.entries ?? {};
      for (const date of new Set([...Object.keys(a),...Object.keys(b)])) {
        if (!date.startsWith(month+'-') || date < today || date < from || date > to) continue;
        if (a[date] !== 'HO' && b[date] !== 'HO') continue;
        if (a[date] === b[date] && oldRow?.name === row?.name && oldRow?.company === row?.company) continue;
        if (!changes.has(id)) changes.set(id,{id,removed:[],added:[]});
        const change = changes.get(id);
        if(oldRow)change.oldName=oldRow.name;
        if(row){change.name=row.name;change.company=row.company;}
        if (a[date] === 'HO') change.removed.push(date);
        if (b[date] === 'HO') change.added.push(date);
      }
    }
  }
  return [...changes.values()];
}

const months='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
const title=date=>months[+date.slice(5,7)-1]+date.slice(2,4);
const serial=date=>Date.parse(date)/86400000+25569;
const clean=s=>String(s??'').trim().toLowerCase().replace(/\s+/g,' ');
const val=c=>c?.effectiveValue?.numberValue??c?.effectiveValue?.stringValue??'';
const header=['No.','Name','Telephone','Company Name','Check-in','Check-out','Total night','Offshore Trip','Remark'];
export function neededTabs(changes){
  return [...new Set(changes.flatMap(c=>[...c.removed,...c.added]).map(title))];
}

export function planKantary({changes,revision},sheets){
  const requests=[],tabs=new Map(),phones=new Map();
  let review=0;
  for(const sheet of sheets){
    const {sheetId,title}=sheet.properties;
    const [head,...rows]=sheet.data[0].rowData;
    if(header.some((v,i)=>clean(val(head.values[i]))!==clean(v)))throw Error('header');
    const entries=rows.map(({values=[]},index)=>{
      const [,name,phone,,start,end,,trip,note]=values.map(val);
      if(name&&phone)phones.set(clean(name),phone);
      return {sheetId,index:index+1,name,phone,start,end,trip,note:note||'',values};
    });
    tabs.set(title,{entries,sheetId});
  }
  function find(date,name){
    const {entries}=tabs.get(title(date));
    return entries.filter(e=>clean(e.name)===clean(name)&&e.trip===serial(date)&&!e.note.endsWith('[Cancelled]'));
  }
  function blank(date){
    const tab=tabs.get(title(date));
    const free=tab.entries.find(e=>!e.name&&!e.values.some((c,i)=>![0,6].includes(i)&&(c.userEnteredValue||c.note)));
    if(free)return free;
    if(tab.entries.length>=100)throw Error('full');
    const e={sheetId:tab.sheetId,index:tab.entries.length+1,values:[],note:''};
    tab.entries.push(e);
    return e;
  }
  function put(e,columnIndex,...values){
    requests.push({updateCells:{start:{sheetId:e.sheetId,rowIndex:e.index,columnIndex},
      fields:'userEnteredValue',rows:[{values:values.map(v=>({userEnteredValue:typeof v==='object'?v:
        typeof v==='number'?{numberValue:v}:{stringValue:String(v)}}))}]}});
  }
  function mark(e,note){
    put(e,8,note);
    requests.push({repeatCell:{range:{sheetId:e.sheetId,startRowIndex:e.index,endRowIndex:e.index+1,startColumnIndex:0,endColumnIndex:9},
      cell:{userEnteredFormat:{backgroundColor:{red:1,green:0.95,blue:0.42}}},fields:'userEnteredFormat.backgroundColor'}});
    e.note=note;
  }
  const remark=(original,text)=>[original,'Planner '+revision+' · '+text].filter(Boolean).join(' · ');
  for(const c of changes){
    const company=/^FVSB$/i.test(c.company)?'FPSO VENTURES SDN BHD':/^intl['’]?\s*sos$/i.test(c.company)?'ISOS':c.company;
    for(const date of c.removed.filter(d=>c.added.includes(d))){
      const existing=find(date,c.oldName);
      if(existing.length!==1){review++;continue;}
      const e=existing[0];
      if(e.name===c.name&&val(e.values[3])===company)continue;
      if(e.values[8]?.userEnteredValue?.formulaValue){review++;continue;}
      put(e,1,c.name,c.phone||e.phone||'',company||'');
      mark(e,remark(e.note,'แก้ไขข้อมูลลูกเรือ HO '+date));
    }
    const old=c.removed.filter(d=>!c.added.includes(d));
    const fresh=c.added.filter(d=>!c.removed.includes(d));
    const move=old.length===1&&fresh.length===1;
    if(old.length&&fresh.length&&!move){review++;continue;}
    const pairs=move?[[old[0],fresh[0]]]:[...old.map(d=>[d,null]),...fresh.map(d=>[null,d])];
    for(const [from,to] of pairs){
      const src=from?find(from,c.oldName):[],dst=to?find(to,c.name):[];
      if(src.length>1||dst.length>1){review++;continue;}
      const prev=src[0];
      if(dst.length&&!prev)continue;
      if(from&&!prev){review++;continue;}
      if(prev&&(prev.values[8]?.userEnteredValue?.formulaValue||prev.start!==prev.trip-1||prev.end!==prev.trip)){
        review++;continue;
      }
      if(prev&&(!to||title(from)!==title(to)||dst.length)){
        mark(prev,remark(prev.note,(to?'ย้าย HO '+from+' → '+to:'ยกเลิก HO '+from)+' [Cancelled]'));
      }
      if(!to||dst.length)continue;
      const target=move&&title(from)===title(to)?prev:blank(to);
      const t=serial(to),n=target.index+1;
      const phone=c.phone||prev?.phone||phones.get(clean(c.name))||'';
      if(!target.values[0]?.userEnteredValue)put(target,0,{formulaValue:'=COUNTA($B$2:B'+n+')'});
      put(target,1,c.name,phone,company||'',t-1,t);
      if(!target.values[6]?.userEnteredValue?.formulaValue)put(target,6,{formulaValue:'=F'+n+'-E'+n});
      put(target,7,t);
      const prior=prev?.values[8]?.effectiveValue?.stringValue||'';
      mark(target,remark(prior,(from?'HO '+from+' → '+to:'เพิ่ม HO '+to)+(!phone?' · ตรวจเบอร์โทร':'')));
      Object.assign(target,{name:c.name,trip:t,start:t-1,end:t});
    }
  }
  return {requests,review};
}
