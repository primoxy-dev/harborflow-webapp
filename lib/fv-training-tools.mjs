import {iso,key} from './fv-certificates.mjs';
import {addDays,conflict,catalog,prepare} from './fv-plan.mjs';
export const costTypes=['ค่าอบรม','โรงแรม','เที่ยวบิน','รถรับส่ง'];
export function costs(input){
 if(!input||!['THB','USD','SGD','EUR','MYR'].includes(input.currency)||!Array.isArray(input.items)||input.items.length!==4||
 input.items.some(x=>!Number.isSafeInteger(x)||x<0||x>1e12)||typeof input.ref!=='string'||input.ref.length>100||/[\x00-\x1f]/.test(input.ref))throw Error('ตรวจยอดเงิน สกุลเงิน และ Komathi Ref.');
 return {currency:input.currency,items:input.items,total:input.items.reduce((a,b)=>a+b,0),ref:input.ref.trim()};
}
export function recommend(crew,s,plans,on){
 if(!s?.code||s.completed||s.start<on||!iso(s.start)||!iso(s.end)||s.start>s.end||s.end>addDays(s.start,59))return [];
 return crew.flatMap(p=>{
  const v=p.cells?.[s.code];
  if(s.members.includes(p.id)||!(v==='required'||iso(v)&&v<=addDays(s.start,90))||conflict(p,s,plans))return [];
  return [{id:p.id,name:p.name,value:v,reason:v==='required'?'ต้องอบรม':(v<on?'หมดอายุแล้ว':v<s.start?'หมดก่อนอบรม':'ใกล้หมดอายุ')+' · '+v}];
 }).sort((a,b)=>(a.value==='required'?'':a.value).localeCompare(b.value==='required'?'':b.value));
}
const months='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const day=(y,m,d)=>String(y).padStart(4,'20')+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');
function dateValue(raw){
 const v=String(raw??'').trim();
 if(iso(v))return v;
 if(/^\d{5}$/.test(v)&&+v>=36526&&+v<73051)return addDays('1899-12-30',+v);
 const a=v.match(/^(\d{1,2})[./-](\d{1,2})[./-](20\d\d)$/);
 if(a)return day(a[3],a[2],a[1]);
 const m=v.match(/^(\d{1,2})[\s.-]+([A-Za-z]{3,9})[\s.-]+((?:20)?\d\d)$/);
 return m?day(m[3],months.indexOf(m[2].slice(0,3).toLowerCase())+1,m[1]):'';
}
export function scheduleRows(rows,provider=''){
 const result=[];
 let header=null,course='';
 const put=(name,start,end,org)=>{
  if(!name||!iso(start)||!iso(end)||end<start||!/^20/.test(start)||end>addDays(start,59))return;
  const found=catalog.find(([n])=>key(n)===key(name));
  result.push({course:found?.[0]||name,code:found?.[1]||'',start,end,provider:org||provider});
 };
 for(const raw of rows){
  const cols=Array.from(raw,v=>String(v??'').trim());
  const fields=cols.map(x=>x.toLowerCase().replace(/[ _.-]/g,''));
  const col=re=>fields.findIndex(f=>re.test(f));
  const c=col(/^(course|coursename|trainingcourse|หลักสูตร|ชื่อหลักสูตร)$/),a=col(/^(start|startdate|date|trainingdate|วันที่|เริ่ม|วันที่เริ่ม|วันเริ่มอบรม)$/);
  if(c>=0&&a>=0){header={c,a,b:col(/^(end|enddate|ถึง|วันสิ้นสุด|วันที่สิ้นสุด)$/),org:col(/^(provider|trainingprovider|institute|สถาบัน)$/)};continue}
  if(header){
   const {c,a,b,org}=header;
   put(cols[c],dateValue(cols[a]),cols[b]?dateValue(cols[b]):dateValue(cols[a]),cols[org]);
   continue;
  }
  const line=cols.join(' ').trim().replace(/\s+/g,' ');
  if(!line)continue;
  const matches=[...line.matchAll(/\b(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?\s+([A-Za-z]{3,9})\s+((?:20)?\d{2})\b/g)];
  if(!matches.length){course=line.length<161?line:'';continue}
  const prefix=line.slice(0,matches[0].index).trim();
  if(prefix)course=prefix;
  for(const [,d,e,m,y] of matches)put(course,dateValue(d+' '+m+' '+y),dateValue((e||d)+' '+m+' '+y),provider);
 }
 return result;
}
export const sameSession=(a,b)=>a.start===b.start&&key(a.provider)===key(b.provider)&&key(a.course)===key(b.course);
export function importSessions(rows,plans,id){
 if(!Array.isArray(rows)||!rows.length||rows.length>100)throw Error('เลือก 1–100 รอบ');
 const added=[];
 for(const r of rows){
  const {provider,course,start,end}=r;
  if(!provider||!course)throw Error('กรอกสถาบันและหลักสูตร');
  const code=catalog.find(([n])=>key(n)===key(course))?.[1]||'';
  added.push(prepare({provider,course,start,end,code,special:false,members:[],minimum:0},[...plans,...added],[],id()));
 }
 return added;
}
