import {openWorkbookZip,documentXml} from './fpso-schedule.mjs';
import {department,validRecords,iso} from './lib/fv-certificates.mjs';

const formats={
 THAI:['Thai',2,2,'safety hda dg hlo frb boat crane assess grade gas basic advanced inspector rig height space',99],
 FILIPINO:['Filipino',4,1,'safety hda hlo frb boat gas inspector rig hms crane height space',12],
 INDIAN:['Indian',3,1,'safety hda hlo frb boat crane gas basic inspector rig height hms space',15]
};
const headers={safety:/BOSIET/i,hda:/HDA|assistant/i,hlo:/HLO/i,frb:/fast rescue/i,boat:/coxswain/i,crane:/crane operator/i,assess:/asses/i,grade:/classification/i,gas:/gas tester/i,basic:/basic.*scaff/i,advanced:/advance.*scaff/i,inspector:/scaff.*inspector/i,rig:/rigging/i,height:/height/i,space:/space/i,hms:/monitoring system/i,dg:/DG REGULATIONS/i};
function decode(text,issued,offset,where){
 if(/^req(uired)?$/i.test(text))return 'required';
 if(/^N\/?A$/i.test(text))return 'na';
 if(/^optional$/i.test(text))return 'optional';
 const date=/^\d{5}(\.0+)?$/.test(text)?new Date((Number(text)-offset)*86400000).toISOString().slice(0,10):text;
 if(!iso(date))throw Error('ตรวจสอบวันที่หรือสถานะที่ '+where);
 return (issued?'issue:':'')+date;
}
const all=(node,tag)=>Array.from(node.getElementsByTagNameNS('*',tag));
const runs=node=>all(node,'t').map(n=>n.textContent).join('');
export async function trainingFile(file){
 if(file.size>12*1024*1024)throw Error('ขนาดไฟล์เกิน 12 MB');
 const read=openWorkbookZip(await file.arrayBuffer());
 const book=documentXml(await read('xl/workbook.xml'));
 const rels=all(documentXml(await read('xl/_rels/workbook.xml.rels')),'Relationship');
 const text=await read('xl/sharedStrings.xml');
 const strings=text?all(documentXml(text),'si').map(runs):[];
 const offset=['1','true'].includes(all(book,'workbookPr')[0]?.getAttribute('date1904'))?24107:25569;
 const results=[];
 for(const [title,[nation,head,start,keys,issued]] of Object.entries(formats)){
   const sheet=all(book,'sheet').find(n=>n.getAttribute('name').trim().toUpperCase()===title);
   const id=sheet&&Array.from(sheet.attributes).find(a=>a.localName==='id')?.value;
   const path=rels.find(n=>n.getAttribute('Id')===id)?.getAttribute('Target');
   if(!path||! /^(?:\/xl\/)?worksheets\/[\w.-]+\.xml$/.test(path))throw Error('ไม่พบชีต '+title);
   const doc=documentXml(await read(path.startsWith('/')?path.slice(1):'xl/'+path));
   const grid=new Map();
   for(const c of all(doc,'c')){
     const type=c.getAttribute('t'),raw=all(c,'v')[0]?.textContent;
     const val=type==='s'?strings[Number(raw)]:type==='inlineStr'?runs(c):raw;
     if(val)grid.set(c.getAttribute('r'),val.trim());
   }
   const col=n=>String.fromCharCode(64+n);
   const cell=(n,i)=>grid.get(col(n)+i)||'';
   const items=keys.split(' ');
   if(items.some((code,i)=>!headers[code].test(cell(start+2+i,head)))||
      (issued<99&&!/issue/i.test(cell(issued,2))))throw Error('ตรวจสอบหัวคอลัมน์ในชีต '+title);
   let group='',count=0;
   for(const row of all(doc,'row')){
     const i=Number(row.getAttribute('r'));
     if(i<=head)continue;
     const name=cell(start,i),rank=cell(start+1,i);
     if(!name)continue;
     if(!rank&&/^(deck department|engine department|isos)$/i.test(name)){group=department(name)||'ISOS';continue;}
     if(!rank)continue;
     const r={name:name.replace(/\s*\(new crew\)/i,''),rank,nation,department:group||department(rank),grade:'',cells:{}};
     items.forEach((code,j)=>{
       const n=start+2+j,v=cell(n,i);
       if(!v)return;
       if(code==='grade')r.grade=v;
       else r.cells[code]=decode(v,n>=issued,offset,title+' '+col(n)+i);
     });
     results.push(r);count++;
   }
   if(!count)throw Error('ไม่พบรายชื่อในชีต '+title);
 }
 if(!validRecords(results))throw Error('พบชื่อซ้ำหรือข้อมูลไม่ครบ กรุณาตรวจสอบไฟล์');
 return results;
}
