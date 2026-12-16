import {courses,codes,labels,reconcile,key,status,validRecords} from './lib/fv-certificates.mjs';
import {trainingFile} from './fv-training-import.mjs';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const choose=(options,selected)=>Object.entries(options).map(([v,label])=>'<option value="'+esc(v)+'" '+(selected===v?'selected':'')+'>'+esc(label)+'</option>').join('');
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date());
const date=v=>v.split('-').reverse().join('/');
const link='https://opito.com/standards-and-qualifications/industry-standards-library/';
const courseHeadings={
 safety:['BOSIET / T-BOSIET / FOET','Basic Offshore Safety Induction and Emergency Training (incl. Tropical) / Further Offshore Emergency Training'],
 hda:['HDA / HERTM','Helideck Assistant / Helideck Emergency Response Team Member'],
 hlo:['HLO / HERTL','Helicopter Landing Officer / Helideck Emergency Response Team Leader']
};
function courseHeader(k){
 const [code,name]=courseHeadings[k]||courses[k];
 return '<th scope="col" class="cert-course"><span>'+esc(code)+'</span>'+esc(name)+'</th>';
}
const guide=codes.map(k=>{
 const [abbr,title,description,period,note,url]=courses[k];
 return `<tr><th>${abbr}</th><td>${title}<small>${description}</small></td><td>${period||'ตรวจจากใบจริง'} ${url?'<a target="_blank" rel="noopener noreferrer" href="'+link+url+'">OPITO ↗</a>':''}</td><td>${note}</td></tr>`;
}).join('');
async function request(data){
 const response=await fetch('/api/operations'+(data?'':'?action=fvTraining'),data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'saveFvTraining',...data})}:{cache:'no-store'});
 const value=await response.json();
 if(!response.ok||!Array.isArray(value.people))throw Error(value.error||'โหลด Training Record ไม่สำเร็จ');
 return value;
}
export async function openTraining(section){
 if(!document.querySelector('link[data-fv-training]')){
   const style=document.createElement('link');
   style.rel='stylesheet';style.href='./fv-training.css';style.dataset.fvTraining='';document.head.append(style);
 }
 const root=document.createElement('div');
 root.className='cert-app';section.replaceChildren(root);
 root.textContent='กำลังโหลด Training Record…';
 let data;
 try{data=await request();}catch(e){root.textContent=e.message;return;}
 let rows,ambiguous,dirty=false,source='',busy=false;
 const f={q:'',department:'',nation:'',code:'',state:''};
 const find=s=>root.querySelector(s);
 function load(records){
   ({rows,ambiguous}=reconcile(records,data.people));
 }
 load(data.records);
 const controls=data.editable?`<button data-import>นำเข้า Excel</button><input type="file" hidden accept=".xlsx" data-file><button class="primary" data-save disabled>บันทึก</button>`:'';
 root.innerHTML=`<section class="panel cert-top"><header><div><h2>Training Record</h2><small>FPSO Ventures · FSO Suksan Salamander</small></div><div>${controls}</div></header>
 <p data-message role="status"></p><div class="cert-counts"></div></section>
 <section class="panel cert-body"><div class="cert-filter">
 <input type="search" aria-label="ค้นหาลูกเรือ" placeholder="ค้นหาชื่อ / ตำแหน่ง" data-filter="q">
 <select aria-label="แผนก" data-filter="department"></select><select aria-label="สัญชาติ" data-filter="nation"></select>
 <select aria-label="หลักสูตร" data-filter="code">${choose({'':'ทุกหลักสูตร',...Object.fromEntries(codes.map(k=>[k,courses[k][0]]))})}</select>
 <select aria-label="สถานะ" data-filter="state">${choose({'':'ทุกสถานะ',...labels,unmatched:'ยังไม่ตรงกับ Crew’s details'})}</select>
 <button data-clear>ล้างตัวกรอง</button></div>
 <div class="cert-sub"></div><div class="cert-scroll" tabindex="0"></div>
 <p>วันที่แสดงเป็น วัน/เดือน/ปี · ออก = วันออกใบ · ? = ตรวจสอบวันที่ · — = ไม่มีข้อมูล · N/A = ไม่เกี่ยวข้อง · Req = ต้องอบรม</p></section>
 <section class="panel cert-guide"><h3>คู่มือหลักสูตรและอายุใบรับรอง</h3>
 <p>ช่วงเวลาอ้างอิงใช้เฉพาะมาตรฐานและรุ่นที่ระบุ ให้ยึดวันหมดอายุบนใบจริงและข้อกำหนดของโครงการก่อนเสมอ ระบบไม่บวกอายุจากวันออกใบเอง ข้อมูล THAI ใช้วันที่เป็นวันหมดอายุ ส่วน FILIPINO คอลัมน์ L–N และ INDIAN คอลัมน์ O เป็นวันออกใบตามหัวตาราง</p>
 <div class="cert-scroll"><table><thead><tr><th>รหัส</th><th>หลักสูตร</th><th>อายุ / รอบทบทวน</th><th>ข้อควรรู้</th></tr></thead><tbody>${guide}</tbody></table></div></section>
 <dialog><form method="dialog"></form></dialog>`;
 const message=text=>find('[data-message]').textContent=text;
 const dialog=find('dialog'),form=find('form');
 function refresh(){
   for(const prop of ['department','nation']){
     const vals=[...new Set(rows.map(r=>r[prop]||'ไม่ระบุ'))].sort();
     if(!vals.includes(f[prop]))f[prop]='';
     find('[data-filter='+prop+']').innerHTML=choose({'':prop==='department'?'ทุกแผนก':'ทุกสัญชาติ',...Object.fromEntries(vals.map(v=>[v,v]))},f[prop]);
   }
   const missing=rows.filter(r=>!r.matched).length;
   message([source,dirty?'ยังไม่บันทึก':data.updated_at?'บันทึกล่าสุด '+new Date(data.updated_at).toLocaleString('en-GB',{timeZone:'Asia/Bangkok'}):data.records.length?'ข้อมูลการอบรม':'เลือกนำเข้า Excel เพื่ออ่านชีต THAI, FILIPINO และ INDIAN',
     missing?'รอจับคู่ '+missing+' คน · คลิกชื่อเพื่อตรวจสอบ':'',ambiguous.length?'ชื่อซ้ำใน Crew’s details '+ambiguous.length+' แถว กรุณาแก้ไขที่ต้นทาง':''].filter(Boolean).join(' · '));
   if(data.editable)find('[data-save]').disabled=!dirty;
   draw();
 }
 function draw(){
   const on=today(),allCols=f.code?[f.code]:codes;
   const grouped=r=>(r.department||'ไม่ระบุ')+' · '+(r.nation||'ไม่ระบุ');
   const list=rows.map((r,i)=>({r,i,group:grouped(r)})).filter(({r})=>
     (!f.department||f.department===(r.department||'ไม่ระบุ'))&&(!f.nation||f.nation===(r.nation||'ไม่ระบุ'))&&
     (r.name+' '+r.rank).toLowerCase().includes(f.q.trim().toLowerCase())).sort((a,b)=>a.group.localeCompare(b.group)||a.r.name.localeCompare(b.r.name));
   const counts={expired:0,soon:0,watch:0,required:0,review:0};
   for(const {r} of list)for(const k of allCols){
     const st=status(r.cells[k],on);
     if(Object.hasOwn(counts,st))counts[st]++;
   }
   find('.cert-counts').innerHTML=Object.entries(counts).map(([k,n])=>`<button class="ct-${k}" data-state="${k}" aria-pressed="${f.state===k}">${labels[k]}<strong>${n}</strong></button>`).join('');
   const visible=list.filter(({r})=>!f.state||(f.state==='unmatched'?!r.matched:allCols.some(k=>status(r.cells[k],on)===f.state)));
   const cols=f.state&&f.state!=='unmatched'?allCols.filter(k=>visible.some(({r})=>status(r.cells[k],on)===f.state)):allCols;
   find('.cert-sub').textContent='แสดง '+visible.length+' จาก '+list.length+' คน · ตัวเลขด้านบนนับรายการก่อนกรองสถานะ ณ '+date(on)+(data.editable?' · คลิกวันที่เพื่อแก้ไข':'');
   let group='',html='';
   for(const {r,i,group:g} of visible){
     if(g!==group){
       group=g;
       html+=`<tr class="cert-group"><th colspan="${cols.length+1}"><span>${esc(group)} (${visible.filter(v=>v.group===g).length})</span></th></tr>`;
     }
     html+=`<tr><th scope="row"><button data-row="${i}" ${data.editable?'':'disabled'}>${esc(r.name)}${r.matched?'':' ⚠'}<small>${esc(r.rank)}${r.grade&&r.grade!=='N/A'?' · Class '+esc(r.grade):''}</small></button></th>`;
     for(const k of cols){
       const v=r.cells[k],st=status(v,on);
       const display=st==='required'?'Req':st==='empty'?'—':st==='issue'||st==='review'?(st==='review'?'? ':'ออก ')+date(v.slice(6)):['na','optional'].includes(st)?labels[st]:date(v);
       const hint=esc([r.name,courses[k][1],labels[st],display].join(' · '));
       html+=`<td><button class="ct-${st}" title="${hint}" aria-label="${hint}" data-row="${i}" data-code="${k}" ${data.editable?'':'disabled'}>${display}</button></td>`;
     }
     html+='</tr>';
   }
   find('.cert-body .cert-scroll').innerHTML=visible.length?`<table><thead><tr><th scope="col">ลูกเรือ / ตำแหน่ง</th>${cols.map(courseHeader).join('')}</tr></thead><tbody>${html}</tbody></table>`:'<p>ไม่พบรายชื่อที่ตรงกับตัวกรองหรือยังไม่มีข้อมูลลูกเรือ</p>';
 }
 function reset(){
   for(const el of root.querySelectorAll('[data-filter]'))el.value=f[el.dataset.filter]='';
 }
 function edit(i,k){
   const r=rows[i];
   const field=(prop,title)=>`<label>${title}<input name="${prop}" maxlength="100" value="${esc(r[prop])}"></label>`;
   const available=rows.flatMap((p,j)=>p.matched&&!Object.keys(p.cells).length&&j!==i?[[j,p.name+' · '+p.rank]]:[]);
   const v=r.cells[k]||'',type=v.startsWith('issue:')?'issue':v.includes('-')?'expiry':v;
   form.innerHTML=`<h3>${esc(r.name)}</h3><p>${esc(k?courses[k][1]:r.rank)}</p>`+
   (k?`<label>ประเภทข้อมูล<select name="kind">${choose({expiry:'วันหมดอายุ',issue:'วันออกใบ',required:'ต้องอบรม',optional:'Optional',na:'N/A','':'ล้างข้อมูล'},type||(!v?'expiry':type))}</select></label>
     <label>วันที่<input name="date" type="date" value="${esc(type==='issue'?v.slice(6):type==='expiry'?v:'')}"></label>`:
     ((!r.matched?'<label>จับคู่กับ Crew’s details<select name="match"><option value="">ยังไม่จับคู่</option>'+choose(Object.fromEntries(available))+'</select></label>':'')+
       field('department','แผนก')+field('nation','สัญชาติ')+field('grade','Crane Classification')))+
   '<footer><button type="button" data-cancel>ยกเลิก</button><button class="primary">ตกลง</button></footer>';
   if(k){
     const sync=()=>{form.elements.date.disabled=!['expiry','issue'].includes(form.elements.kind.value);form.elements.date.required=!form.elements.date.disabled;};
     form.elements.kind.onchange=sync;sync();
   }
   form.onsubmit=e=>{
     e.preventDefault();
     const x=Object.fromEntries(new FormData(form));
     if(k){
       if(!x.kind)delete r.cells[k];
       else r.cells[k]=x.kind==='issue'?'issue:'+x.date:x.kind==='expiry'?x.date:x.kind;
     }else{
       for(const prop of ['department','nation','grade'])r[prop]=x[prop].trim();
       if(x.match){
         const p=rows[Number(x.match)];
         Object.assign(r,{sourceName:r.sourceName||r.name,name:p.name,rank:p.rank,matched:true});
         rows.splice(Number(x.match),1);
       }
     }
     dirty=true;dialog.close();refresh();
   };
   dialog.showModal();
 }
 root.onclick=async e=>{
   const b=e.target.closest('button');
   if(!b||busy)return;
   const a=b.dataset;
   if('cancel' in a){dialog.close();return;}
   if('clear' in a){reset();draw();}
   if(a.state){f.state=f.state===a.state?'':a.state;find('[data-filter=state]').value=f.state;draw();}
   if(!data.editable)return;
   if('row' in a)edit(Number(a.row),a.code);
   if('import' in a)find('[data-file]').click();
   if('save' in a&&dirty){
     const records=rows.map(({matched,...r})=>r);
     if(!validRecords(records))return message('ตรวจสอบชื่อซ้ำและวันที่ก่อนบันทึก');
     busy=true;root.inert=true;
     try{
       data=await request({revision:data.revision,records});dirty=false;source='';load(data.records);refresh();
     }catch(err){message(err.message+' · ยังไม่บันทึก');}
     finally{busy=false;root.inert=false;}
   }
 };
 root.oninput=e=>{
   const field=e.target.dataset.filter;
   if(field){f[field]=e.target.value;draw();}
 };
 find('[data-file]').onchange=async e=>{
   const file=e.target.files[0];e.target.value='';
   if(!file||!data.editable||busy)return;
   busy=true;root.inert=true;
   try{
     const imported=await trainingFile(file);
     const merged=new Map(rows.map(({matched,...r})=>[key(r.name),r]));
     const aliases=new Map(rows.filter(r=>r.sourceName).map(r=>[key(r.sourceName),r]));
     const seen=new Set();
     let changes=0;
     for(const r of imported){
       const alias=aliases.get(key(r.name));
       if(alias){
         if(merged.has(key(r.name))&&key(alias.name)!==key(r.name))throw Error('ชื่อที่จับคู่ไว้ตรงกับลูกเรืออีกคน กรุณาตรวจสอบ Crew’s details');
         r.name=alias.name;
       }
       if(seen.has(key(r.name)))throw Error('พบชื่อที่จับคู่ซ้ำ กรุณาตรวจสอบรายชื่อ');
       seen.add(key(r.name));
       const existing=merged.get(key(r.name));
       if(existing){
         if(existing.sourceName)r.sourceName=existing.sourceName;
         changes+=Object.keys(r.cells).filter(k=>existing.cells[k]&&existing.cells[k]!==r.cells[k]).length;
         r.cells={...existing.cells,...r.cells};
         r.grade=r.grade||existing.grade;
         if(existing.nation&&existing.department)r.department=existing.department;
       }
       merged.set(key(r.name),r);
     }
     if(changes&&!confirm('มีข้อมูลเดิมต่างจากไฟล์ '+changes+' ช่อง ใช้ค่าจากไฟล์แทนเพื่อดูก่อนบันทึกหรือไม่?')){refresh();return;}
     load([...merged.values()]);dirty=true;source='นำเข้า '+imported.length+' คน · '+file.name;reset();refresh();
   }catch(err){message(err.message);}
   finally{busy=false;root.inert=false;}
 };
 refresh();
}
