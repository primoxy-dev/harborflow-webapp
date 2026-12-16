// Reference intervals apply only to the named product, never to a crew record automatically.
export const courses={
 safety:['BOSIET','BOSIET / T-BOSIET / FOET','ความปลอดภัยและการรับเหตุฉุกเฉินนอกชายฝั่ง','T-BOSIET → T-FOET ไม่เกิน 4 ปี','ตรวจรุ่นเขตร้อนและชนิดอุปกรณ์ตามใบจริง','tropical-basic-offshore-safety-induction-and-emergency-training-t-bosiet'],
 hda:['HDA','Helideck Assistant / HERTM','ผู้ช่วยลานเฮลิคอปเตอร์และสมาชิกทีมฉุกเฉิน','HERTM Further 2 ปี','ตรวจว่าระบุ HDA หรือ HERTM','helideck-emergency-response-team-member-further-training'],
 dg:['DG','Dangerous Goods Regulations','การจัดการสินค้าอันตรายสำหรับผู้ปฏิบัติงานนอกชายฝั่ง','','ตรวจประเภทงานและรอบ Recurrent'],
 hlo:['HLO','Helicopter Landing Officer / HERTL','เจ้าหน้าที่ลานเฮลิคอปเตอร์หรือหัวหน้าทีมฉุกเฉิน','HERTL Initial 2 ปี','ตรวจคุณวุฒิแยกตามหน้าที่','helideck-emergency-response-team-leader-initial-training-standard'],
 frb:['FRB','Fast Rescue Boat','การปฏิบัติหน้าที่ประจำเรือกู้ภัยเร็ว','OODTP FRC/DC Boatman 3 ปี','ใช้เฉพาะเมื่อรหัสหลักสูตรตรงกัน','oodtp-fast-rescue-craft-frc-dc-boatman'],
 boat:['Coxswain','Offshore Lifeboat Coxswain','การควบคุมเรือชูชีพนอกชายฝั่ง','Single Fall Further 2 ปี','ตรวจระบบปล่อยเรือที่รับรอง','offshore-lifeboat-coxswain-further-training-single-fall'],
 crane:['Crane','Offshore Crane Operator','ผู้ควบคุมเครนนอกชายฝั่ง','Stage 3 Vessel Subsea Lifting 2 ปี','ตรวจระดับและประเภทงานยก','offshore-crane-operator-stage-3-competence-assessment-vessel-subsea-lifting'],
 assess:['Crane Assmt','Crane Operator Assessment License','ประเมินผู้ควบคุมเครนบนเรือ','','ไฟล์ระบุการประเมิน 2 ครั้ง ตรวจระดับ Classification แยกต่างหาก'],
 gas:['AGT','Authorized Gas Tester','การตรวจวัดก๊าซก่อนและระหว่างงาน','AGT 9240 · 3 ปี','ตรวจรหัสหลักสูตรบนใบ','authorised-gas-tester-training-standard'],
 basic:['Basic Scaf','Basic Scaffolding','งานนั่งร้านพื้นฐาน','','ตรวจข้อกำหนดเมื่อมีใบขั้นสูงแล้ว'],
 advanced:['Adv Scaf','Advanced Scaffolding','งานนั่งร้านขั้นสูง','','ไฟล์ระบุสำหรับ Deck CGPR'],
 inspector:['Scaf Insp','Scaffolding Inspector','การตรวจสอบนั่งร้าน','','แยกจากใบผู้ปฏิบัติงาน'],
 rig:['Rigging','Rigging and Slinging','การผูกยึดและคล้องอุปกรณ์ยก','Rigger Competence Assessment 2 ปี','ตรวจว่าเป็นใบอบรมหรือใบประเมิน','rigger-competence-assessment-previously-stage-3'],
 height:['WAH','Working at Height / Rescue','การทำงานบนที่สูงและการช่วยเหลือ','Essentials Practical 3 ปี','หลักสูตรกู้ภัยอาจมีรอบสั้นกว่า ตรวจทั้งสองใบ','working-at-height-essentials-practical'],
 space:['Space','Offshore Confined Space / Enclosed Space Entry','การเข้าทำงานในที่อับอากาศ','Confined Space Entry 3 ปี','ตรวจมาตรฐานและรอบที่ผู้ว่าจ้างกำหนด','confined-space-entry'],
 hms:['HMS','Helideck Monitoring System','การใช้ระบบติดตามสภาพลานเฮลิคอปเตอร์','','ตรวจผู้ให้บริการและรุ่นระบบ']
};
export const codes=Object.keys(courses);
export const labels={expired:'หมดอายุ',soon:'ภายใน 30 วัน',watch:'31–90 วัน',valid:'เกิน 90 วัน',required:'ต้องอบรม',issue:'วันออกใบ',review:'ตรวจวันที่',optional:'Optional',na:'N/A',empty:'ไม่มีข้อมูล'};
export const iso=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export const key=s=>s.normalize('NFKC').toLowerCase().replace(/\(new crew\)/gi,'').replace(/^\s*(mr|ms|mrs)\.?\s+/,'').replace(/[^\p{L}\p{M}\d]+/gu,' ').trim().split(/ +/).sort().join(' ');
export function status(v,today){
 if(!v)return 'empty';
 if(v.startsWith('issue:'))return v.slice(6)>today?'review':'issue';
 if(!iso(v))return v;
 const days=(Date.parse(v)-Date.parse(today))/86400000;
 return days<0?'expired':days<=30?'soon':days<=90?'watch':'valid';
}
export function validRecords(rows){
 return Array.isArray(rows)&&rows.length<=500&&rows.every(r=>r&&
   Object.keys(r).every(k=>['name','department','nation','rank','grade','cells','sourceName'].includes(k))&&
   [r.name,r.department,r.nation,r.rank,r.grade,r.sourceName??''].every(v=>typeof v==='string'&&v.length<=200)&&key(r.name)&&
   r.cells&&typeof r.cells==='object'&&!Array.isArray(r.cells)&&Object.entries(r.cells).every(([k,v])=>codes.includes(k)&&
     (['required','na','optional'].includes(v)||iso(v)||(typeof v==='string'&&v.startsWith('issue:')&&iso(v.slice(6))))))&&
   new Set(rows.map(r=>key(r.name))).size===rows.length&&
   new Set(rows.map(r=>key(r.sourceName||r.name))).size===rows.length;
}
export function department(rank){
 if(/medic/i.test(rank))return 'ISOS';
 if(/maint|engine|e\s*&\s*i|oiler|fitter|welder/i.test(rank))return 'Engine';
 if(/marine|deck|master|safety|bosun|pump|\bAB\b/i.test(rank))return 'Deck';
 return '';
}
export function rosterPeople(rows){
 let rank='';
 return rows.flatMap(row=>{
   rank=row[2].trim()||rank;
   return row[1].trim()?[{name:row[1].trim(),rank}]:[];
 });
}
export function reconcile(records,people){
 const byName=new Map();
 for(const p of people){
  const k=key(p.name);
   byName.set(k,byName.has(k)?null:p);
 }
 const used=new Set();
 const result=records.map(r=>{
   const p=byName.get(key(r.name));
   if(p)used.add(p);
   return {...r,name:p?.name||r.name,rank:p?.rank||r.rank,matched:!!p};
 });
 for(const p of people)if(!used.has(p)&&byName.get(key(p.name)))result.push({...p,matched:true,department:department(p.rank),nation:'',grade:'',cells:{}});
 return {rows:result,ambiguous:people.filter(p=>!byName.get(key(p.name)))};
}

// Match only a single roster entry. Never use a position or a partial name.
export function rotationTraining({people,records},name,today,rotationDate){
 const id=key(name||'');
 const matches=people.filter(p=>id&&key(p.name)===id);
 if(!matches.length)return {message:'ไม่พบชื่อใน Crew’s details'};
 const linked=records.filter(r=>key(r.name)===id);
 if(matches.length!==1||linked.length>1)return {message:'ชื่อซ้ำ · ตรวจสอบ Crew’s details'};
 if(!linked.length)return {message:'ยังไม่มี Training Record'};
 const order=['expired','before','soon','watch','required','review','issue','valid'];
 const items=[];
 for(const code of codes){
   const value=linked[0].cells[code];
   const state=status(value,today);
   if(!order.includes(state))continue;
   const kind=iso(value)&&state!=='expired'&&value<rotationDate?'before':state;
   const date=iso(value)?value:value.startsWith('issue:')?value.slice(6):'';
   items.push({code,kind,date,label:kind==='before'?'หมดก่อนวันเดินทาง':labels[kind]});
 }
 if(!items.length)return {message:'ไม่มีวันที่หรือหลักสูตรที่ต้องติดตาม'};
 items.sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind)||a.date.localeCompare(b.date));
 const alerts=items.filter(x=>x.kind!=='valid');
 const first=items[0];
 const summary=alerts.length?first.label+' '+alerts.filter(x=>x.kind===first.kind).length:'อายุเกิน 90 วัน · '+items.length;
 return {items,alerts,summary,kind:first.kind};
}
