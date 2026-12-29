import {openWorkbookZip,documentXml} from './fpso-schedule.mjs';
import {scheduleRows,sameSession} from './lib/fv-training-tools.mjs';
const all=(e,t)=>[...e.getElementsByTagNameNS('*',t)];
const txt=e=>all(e,'t').map(n=>n.textContent).join('');
export async function workbook(buffer,provider){
 const read=openWorkbookZip(buffer);
 const shared=await read('xl/sharedStrings.xml');
 const strings=shared?all(documentXml(shared),'si').map(txt):[];
 const book=documentXml(await read('xl/workbook.xml'));
 const paths=all(documentXml(await read('xl/_rels/workbook.xml.rels')),'Relationship');
 const out=[];
 for(const sheet of all(book,'sheet').slice(0,12)){
  if(['hidden','veryHidden'].includes(sheet.getAttribute('state')))continue;
  const path=paths.find(r=>r.getAttribute('Id')===sheet.getAttribute('r:id'))?.getAttribute('Target')?.replace(/^\/?xl\//,'');
  if(!/^worksheets\/[\w.-]+\.xml$/.test(path))continue;
  const rows=all(documentXml(await read('xl/'+path)),'row').slice(0,2000).map(row=>{
   const fields=[];
   for(const cell of all(row,'c')){
    const letters=cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0]||'';
    const col=[...letters].reduce((n,c)=>26*n+c.charCodeAt(0)-64,0)-1;
    if(col<0||col>80)continue;
    const v=all(cell,'v')[0]?.textContent||'',type=cell.getAttribute('t');
    fields[col]=type==='inlineStr'?txt(cell):type==='s'?strings[Number(v)]:v;
   }
   return fields;
  });
  out.push(...scheduleRows(rows,provider));
 }
 return out;
}
export function importDialog(root,data,run,done){
 const d=document.createElement('dialog');d.className='tp-result tp-import';
 d.innerHTML='<form><h3>นำเข้าตารางอบรม</h3><label class="field">สถาบันสำหรับแถวที่ไม่ระบุ<input maxlength="100" placeholder="ชื่อสถาบัน"></label><label class="tp-drop">ลาก Excel หรืออีเมลมาวาง · คลิกเลือกไฟล์<input type="file" accept=".xlsx,.eml,.msg"></label><small>Excel สูงสุด 12 MB · Course, Start date, End date, Provider<br>EML / MSG สูงสุด 3 MB · อ่านเนื้อเมลหรือ Excel แนบ 1 ไฟล์</small><div role="alert"></div><section></section><div class="tp-row"><button type="button">ปิด</button><button class="go" disabled>นำเข้ารอบที่เลือก</button></div></form>';
 root.append(d);d.onclose=()=>d.remove();d.showModal();
 const q=k=>d.querySelector(k),provider=q('input'),msg=q('[role=alert]'),save=q('.go'),file=q('[type=file]'),list=q('section');
 let rows=[],busy=false;
 q('button').onclick=()=>{if(!busy)d.close()};
 d.oncancel=e=>{if(busy)e.preventDefault()};
 const selected=()=>rows.map(r=>({...r,provider:r.provider||provider.value.trim()}));
 function paint(){
  list.replaceChildren();
  const items=selected();
  let count=0;
  items.forEach((r,i)=>{
   const dup=[...data.plans,...items.slice(0,i)].some(t=>sameSession(t,r));
   const label=document.createElement('label'),box=document.createElement('input');
   box.type='checkbox';box.disabled=dup||!r.provider;box.checked=!box.disabled;box.value=i;
   if(box.checked)count++;
   label.append(box,document.createTextNode(' '+r.course+' · '+r.start+' – '+r.end+' · '+(r.provider||'กรอกสถาบัน')+(r.availableSeats!=null?' · ว่าง '+r.availableSeats+' ที่ตามอีเมล':'')+(dup?' · มีรอบนี้แล้ว':'')));
   list.append(label);
  });
  msg.textContent=rows.length?'พบ '+rows.length+' รอบ · เพิ่มได้ '+count+' รอบ':'ไม่พบรอบที่อ่านได้ กรุณาตรวจชื่อคอลัมน์และวันที่';
  save.disabled=!count;
 }
 async function load(f){
  if(!f||busy)return;
  rows=[];busy=true;save.disabled=true;list.replaceChildren();msg.textContent='กำลังอ่านตาราง…';
  try{
   if(/\.xlsx$/i.test(f.name)&&f.size<=12582912)rows=await workbook(await f.arrayBuffer(),'');
   else if(/\.(msg|eml)$/i.test(f.name)&&f.size<=3000000){
    const content=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=()=>reject(Error('อ่านไฟล์ไม่ได้'));r.readAsDataURL(f)});
    const mail=await run({op:'mail',file:{name:f.name,data:content}});
    if(mail.provider)provider.value=mail.provider;
    rows=mail.workbook?await workbook(Uint8Array.from(atob(mail.workbook),c=>c.charCodeAt(0)).buffer,''):mail.rows;
   }else throw Error('ตรวจประเภทและขนาดไฟล์');
   if(rows.length>500){rows=[];throw Error('ไฟล์มีมากกว่า 500 รอบ กรุณาแบ่งไฟล์')}
   paint();
   if(rows.some(r=>r.availableSeats!=null))msg.textContent+=' · เฉพาะรอบที่ระบุวันที่ ไม่รวมตารางรายสัปดาห์และรอบตามคำขอ';
  }catch(e){msg.textContent=e.message}finally{busy=false}
 }
 provider.oninput=()=>{if(rows.length&&!busy)paint()};
 file.onchange=()=>load(file.files[0]);
 d.ondragover=e=>e.preventDefault();d.ondrop=e=>{e.preventDefault();if(e.dataTransfer.files.length===1)load(e.dataTransfer.files[0]);else msg.textContent='เลือกครั้งละ 1 ไฟล์'};
 q('form').onsubmit=async e=>{
  e.preventDefault();if(busy)return;
  const items=selected(),batch=[...list.querySelectorAll('input:checked')].map(b=>items[b.value]);
  if(!batch.length||batch.length>100){msg.textContent='เลือก 1–100 รอบ';return}
  busy=true;save.disabled=true;
  try{const next=await run({op:'import',rows:batch});d.close();done(next)}catch(e){msg.textContent=e.message}
  finally{busy=false;save.disabled=false}
 };
}
