import {openWorkbookZip,documentXml} from '../fpso-schedule.mjs';

export const crewHeaders=['No.','Name','Rank','Birth day','Birth month','Birth year','Age','Nearest Airport','Residence','Contact No.','Email'];
const aliases=[
  ['no','number'],['name','crewname','fullname','nameandsurname'],['rank','position'],
  ['birthday','day','dd'],['birthmonth','month','mmm','mm'],['birthyear','year','yyyy'],
  ['age'],['nearestairport','airport'],['residence','address'],['contactno','contactnumber','phone','mobile','telephone','tel','mobileno'],['email','emailaddress']
];
const normalize=v=>String(v??'').normalize('NFC').trim().replace(/\s+/g,' ').toLowerCase();
const header=v=>normalize(v).replace(/[^a-z]/g,'');
const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const all=(node,key)=>Array.from(node.getElementsByTagNameNS('*',key));
const runs=node=>all(node,'t').map(t=>t.textContent).join('');
const col=ref=>[...ref.match(/^[A-Z]+/)?.[0]||''].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0)-1;

function birth(value,epoch,line){
  let d,m,y;
  if(/^\d{4,5}(?:\.0+)?$/.test(value)){
    const dt=new Date(epoch+Number(value)*86400000);
    d=dt.getUTCDate();m=dt.getUTCMonth()+1;y=dt.getUTCFullYear();
  }else{
    const parts=value.split(/[-/.\s]+/);
    if(parts.length!==3)throw Error('ตรวจสอบ DOB แถว '+line+' ใช้วัน/เดือน/ปี ค.ศ. 4 หลัก');
    [d,m,y]=parts[0].length===4?parts.reverse():parts;
  }
  if(!/^\d+$/.test(m))m=months.findIndex(v=>normalize(v)===normalize(m).slice(0,3))+1;
  const dt=new Date(Date.UTC(+y,+m-1,+d));
  if(+y<1900||+y>new Date().getFullYear()||+d!==dt.getUTCDate()||+m!==dt.getUTCMonth()+1||+y!==dt.getUTCFullYear())
    throw Error('ตรวจสอบวันเกิดแถว '+line);
  return [String(+d),months[+m-1],String(+y)];
}

export function parseCrewSheet(rows,date1904=false){
  const at=rows.findIndex(({values:v})=>{
    const keys=v.map(header);
    return keys.some(k=>aliases[1].includes(k))&&keys.some(k=>aliases.slice(3).some(a=>a.includes(k))||['dob','dateofbirth'].includes(k));
  });
  if(at<0)return null;
  const keys=rows[at].values.map(header);
  const map=aliases.map(a=>keys.findIndex(k=>a.includes(k)));
  const dob=keys.findIndex(k=>['dob','dateofbirth'].includes(k));
  if(dob>=0&&map[6]===dob+3)map.splice(3,3,dob,dob+1,dob+2);
  const epoch=Date.UTC(date1904?1904:1899,date1904?0:11,date1904?1:30);
  const result=[];
  for(const {values,line} of rows.slice(at+1)){
    const row=map.map(i=>String(values[i]??'').trim());
    if(!row[1]){
      if(row[0]||row.slice(7).some(Boolean))throw Error('กรุณาใส่ชื่อแถว '+line);
      continue;
    }
    if(row.some(v=>v.length>500))throw Error('ข้อมูลเกิน 500 ตัวอักษรในแถว '+line);
    if(dob>=0&&map[3]!==dob&&values[dob])row.splice(3,3,...birth(values[dob],epoch,line));
    if(row.slice(3,6).every(Boolean))birth(row.slice(3,6).join('/'),epoch,line);
    if(row.slice(3,6).some(Boolean)&&!row.slice(3,6).every(Boolean))throw Error('กรุณาใส่วันเดือนปีเกิดให้ครบ แถว '+line);
    result.push(row);
    if(result.length>500)throw Error('รองรับลูกเรือไม่เกิน 500 คน');
  }
  if(!result.length)throw Error('ไม่มีรายชื่อลูกเรือในชีต');
  return result;
}

export async function readCrewExcel(file){
  if(file.size>12*1024*1024)throw Error('ไฟล์ Excel ต้องไม่เกิน 12 MB');
  const part=openWorkbookZip(await file.arrayBuffer());
  const book=documentXml(await part('xl/workbook.xml'));
  const rels=all(documentXml(await part('xl/_rels/workbook.xml.rels')),'Relationship');
  const shared=await part('xl/sharedStrings.xml');
  const strings=shared?all(documentXml(shared),'si').map(runs):[];
  const date1904=['1','true'].includes(all(book,'workbookPr')[0]?.getAttribute('date1904'));
  const sheets=all(book,'sheet').filter(s=>!['hidden','veryHidden'].includes(s.getAttribute('state')));
  const preferred=sheets.filter(s=>/crew(s)?detail|crew(s)?data/.test(header(s.getAttribute('name'))));
  const choices=preferred.length?preferred:sheets;
  if(choices.length>12)throw Error('กรุณาตั้งชื่อชีตข้อมูลว่า Crew Details');
  let match;
  for(const sheet of choices){
    const id=Array.from(sheet.attributes).find(a=>a.localName==='id')?.value;
    const target=rels.find(r=>r.getAttribute('Id')===id)?.getAttribute('Target');
    if(!/^(?:\/xl\/)?worksheets\/[\w.-]+\.xml$/.test(target||''))continue;
    const xml=documentXml(await part(target.startsWith('/')?target.slice(1):'xl/'+target));
    const rows=[];
    for(const r of all(xml,'row')){
      const values=[];
      const line=Number(r.getAttribute('r'))||rows.length+1;
      for(const cell of all(r,'c')){
        const index=col(cell.getAttribute('r')||'');
        if(index<0||index>99)continue;
        const type=cell.getAttribute('t'),v=all(cell,'v')[0]?.textContent;
        if(type==='e'||(all(cell,'f').length&&!v))throw Error('ตรวจสอบสูตร Excel แถว '+line+' แล้วบันทึกไฟล์ใหม่');
        const value=type==='s'?strings[Number(v)]:type==='inlineStr'?runs(cell):v;
        if(value)values[index]=value;
      }
      if(values.length)rows.push({values,line});
      if(rows.length>1000)throw Error('กรุณาใช้ชีต Crew Details เฉพาะรายชื่อลูกเรือ');
    }
    const parsed=parseCrewSheet(rows,date1904);
    if(!parsed)continue;
    if(match)throw Error('พบหลายตาราง กรุณาเลือกไฟล์ที่มีชีต Crew Details เพียงชีตเดียว');
    match={sheet:sheet.getAttribute('name'),rows:parsed};
  }
  if(!match)throw Error('ไม่พบตาราง Crew Details กรุณาใช้หัวคอลัมน์ตามไฟล์ Excel ที่ดาวน์โหลด');
  return match;
}

export function compareCrew(existing,incoming){
  const lookup=new Map(),seen=new Set(),changes=[];
  existing.forEach((row,i)=>{
    const key=normalize(row[1]);
    lookup.set(key,lookup.has(key)?-1:i);
  });
  for(const row of incoming){
    const key=normalize(row[1]),index=lookup.get(key);
    if(!key||index===-1||seen.has(key))throw Error('พบชื่อซ้ำหรือไม่ชัดเจน กรุณาตรวจสอบ '+row[1]);
    seen.add(key);
    const before=existing[index]||Array(11).fill('');
    const after=row.map((v,i)=>index===undefined?v:(!v||i===0||i===1?before[i]:v));
    const fields=after.flatMap((v,i)=>v===before[i]?[]:[i]);
    if(fields.length)changes.push({index,before,after,fields,selected:index!==undefined||!existing.length});
  }
  return changes;
}

export function mergeCrew(existing,changes){
  const rows=existing.map(r=>[...r]);
  for(const change of changes.filter(c=>c.selected)){
    if(change.index===undefined)rows.push([...change.after]);
    else rows[change.index]=[...change.after];
  }
  if(rows.length>500)throw Error('รวมแล้วเกิน 500 คน กรุณาลดจำนวนรายชื่อ');
  return rows;
}
