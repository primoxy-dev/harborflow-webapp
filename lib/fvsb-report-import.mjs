import {reportStatus,examLimit} from './fvsb-medical.mjs';
import {driveSession} from './fvsb-medical-drive.mjs';
const key=name=>String(name||'').normalize('NFKC').toLowerCase().replace(/^(?:mr|ms|mrs|miss|capt|khun)\.\s*/,'').replace(/(?:^|\s)(mr|ms|mrs|miss|capt|khun)\.?(?=\s|$)/g,' ').replace(/[^\p{L}\p{M}0-9]+/gu,' ').trim().split(/\s+/).sort().join(' ');
function expiryDate(day,month,year){
 if(year>=2500)year-=543;
 if(year<2000||year>2099||month<1||month>12||day<1||day>31)return '';
 const date=new Date(Date.UTC(year,month-1,day));
 return date.getUTCDate()===day?date.toISOString().slice(0,10):'';
}
const english='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const thai='มกราคม กุมภาพันธ์ มีนาคม เมษายน พฤษภาคม มิถุนายน กรกฎาคม สิงหาคม กันยายน ตุลาคม พฤศจิกายน ธันวาคม'.split(' ');
const shortThai='มค กพ มีค เมย พค มิย กค สค กย ตค พย ธค'.split(' ');
export function extractExpiry(text){
 const found=new Set();
 const pattern=/(?:\b(?:date of (?:expiry|expiration)|expir(?:y|ation)(?: date)?|expires?(?: on)?|valid (?:until|through|to))\b|วัน(?:ที่)?หมดอายุ|ใช้ได้ถึง(?:วันที่)?|มีผลถึง(?:วันที่)?)\s*[:.–-]?\s*(?:\(\s*dd\s*[/.-]\s*mm\s*[/.-]\s*yyyy\s*\))?\s*(?:(\d{4})[-/](\d{1,2})[-/](\d{1,2})|(\d{1,2})[\s./-]+([a-z]+|[ก-๙.]+|\d{1,2})[\s,./-]+(\d{4}))(?!\d)/giu;
 const normalized=text.replace(/[๐-๙]/g,n=>String(n.charCodeAt(0)-3664)).replace(/\s+/g,' ');
 for(const [,y,m,d,dd,mm,yyyy] of normalized.matchAll(pattern)){
   if(y){found.add(expiryDate(+d,+m,+y));continue;}
   const month=mm.toLowerCase().replaceAll('.','');
   const num=Number(month);
   if(num&&num!==+dd&&+dd<=12&&!/dd\s*[/.-]\s*mm\s*[/.-]\s*yyyy/i.test(normalized))return '';
   const index=num||english.indexOf(month.slice(0,3))+1||thai.indexOf(month)+1||shortThai.indexOf(month)+1;
   found.add(expiryDate(+dd,index,+yyyy));
 }
 return found.size===1?[...found][0]:'';
}
export function directoryMatches(state,rows){
 const names=rows.map(row=>key(row[1]));
 return names.map((name,i)=>{
   const matches=state.people.filter(p=>key(p.name)===name);
   if(!name.includes(' ')||names.indexOf(name)!==i||names.lastIndexOf(name)!==i||matches.length>1)return null;
   return {name,personId:matches[0]?.id||'',index:i};
 });
}
export function expiryList(state,roster,today,kor5=false){
 return directoryMatches(state,roster.rows).map(match=>{
   if(!match)return '';
   const docs=state.documents.filter(d=>match.personId&&d.personId===match.personId||!d.personId&&d.reportName===match.name);
   return reportStatus(docs.map(d=>({...d,personId:match.personId})),match.personId,today,today,kor5).expiry||'';
 });
}
export function namedReport(filename,matches){
 const annual=/^(?:\d{1,3}\.\s+)?MR\.\s+(.+?)\s+-\s+MEDICAL REPORT\s+-\s+EXP\.\s+(\d{2})\.([A-Z]{3})\.(20\d\d)\.pdf$/i.exec(filename);
 if(annual){
   const [,name,day,month,year]=annual;
   const match=matches.find(m=>m&&m.name===key(name));
   const expiry=expiryDate(+day,english.indexOf(month.toLowerCase())+1,+year);
   if(match&&expiry)return {...match,expiry,kor5:false};
   return;
 }
 const parts=/^(?:FVSB[- ]+TH\d+\s+)?(Med(?:ical)?(?:[ _-]+Report)?|คร\.?\s*5|Kor\.?\s*5)[ _-]+(.+?)[ _-]+exp[. ]+(\d{1,2})\.(\d{1,2})\.(20\d\d)\.pdf$/i.exec(filename);
 if(!parts)return;
 const [,type,name,day,month,year]=parts;
 const match=matches.find(m=>m&&m.name===key(name));
 const expiry=expiryDate(+day,+month,+year);
 if(match&&expiry)return {...match,expiry,kor5:!/^med/i.test(type)};
}
function labelledDate(text,pattern){
 const dates=new Set();
 for(const hit of text.matchAll(pattern)){
   const value=text.slice(hit.index+hit[0].length,hit.index+hit[0].length+19);
   const date=extractExpiry('Expiry '+value.replace(/^[ |:]+/,'').replace(/^([: ]*\d{1,2} [a-z]{3})(20\d\d)/i,'$1 $2'));
   if(date)dates.add(date);
 }
 return dates.size===1?[...dates][0]:'';
}
export function medicalDates(text,named){
 const pages=text.split('\f').map(v=>v.replace(/\s+/g,' '));
 const hits=[];
 for(const page of pages){
   const cert=/คร\.?\s*5\b|\bkor\.?\s*5\b/i.test(page)||(/medical certificate/i.test(page)&&/seafarer/i.test(page));
   if(!cert&&!/medical (?:report|check[- ]?up|examination)|รายงานตรวจสุขภาพ/i.test(page))continue;
   const exam=labelledDate(page,/\b(?:date of examination|examination date|date of medical examination)\b|วันที่ตรวจสุขภาพ/gi);
   const expiry=cert?labelledDate(page,/\bcertificate expiry date(?:i\b|\b)|วันหมดอายุใบรับรอง/gi):
      labelledDate(page,/\b(?:medical report expiry date|report valid until)\b|วันหมดอายุรายงาน/gi);
   const limit=examLimit(exam,cert);
   if(!expiry&&(cert||!limit))continue;
   if(expiry&&exam&&expiry<exam)continue;
   const end=[limit,expiry].filter(Boolean).sort()[0];
   hits.push({kor5:cert,exam,expiry:end});
 }
 const out=[];
 for(const kor5 of [false,true]){
   const values=hits.filter(v=>v.kor5===kor5);
   if(named&&named.kor5===kor5)values.push(named);
   if(!values.length)continue;
   const exam=values.find(v=>v.exam)?.exam||'';
   if(values.some(v=>v.exam&&v.exam!==exam||exam&&v.expiry<exam))continue;
   out.push({kor5,exam,expiry:values.map(v=>v.expiry).sort()[0]});
 }
 return out;
}
export function identifyReport(text,rows,matches,identityOnly=false){
 const expiry=extractExpiry(text);
 if(!identityOnly&&!expiry)return;
 const words=' '+text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}0-9]+/gu,' ').trim()+' ';
 const hits=rows.map((row,i)=>{
   const parts=key(row[1]).split(' ');
   if(parts.length<2)return null;
   const ordered=String(row[1]).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}0-9]+/gu,' ').trim().split(' ').filter(v=>!['mr','ms','mrs','capt','miss','khun'].includes(v));
   if(ordered.length<2)return null;
   const forms=[ordered,[ordered.at(-1),...ordered.slice(0,-1)],[...ordered.slice(1),ordered[0]]];
   return forms.some(form=>words.includes(' '+form.join(' ')+' '))?i:null;
 }).filter(i=>i!==null);
 if(hits.length!==1||!matches[hits[0]])return;
 return {...matches[hits[0]],expiry};
}
export async function pdfText(bytes){
 const {getDocumentProxy}=await import('unpdf');
 const doc=await getDocumentProxy(bytes,{isEvalSupported:false,useSystemFonts:false,verbosity:0});
 try{
   const pages=[];
   for(let i=1;i<=Math.min(doc.numPages,8);i++){
     const page=await doc.getPage(i);
     const content=await page.getTextContent();
     pages.push(content.items.map(v=>v.str).join(' '));
   }
   return pages.join('\f');
 }finally{await doc.loadingTask.destroy();}
}
export async function scanReports(state,roster,env=process.env,request=fetch,read=pdfText){
 const session=await driveSession(env.FVSB_REPORT_FOLDER?{
   FVSB_DRIVE_FOLDER:env.FVSB_DRIVE_FOLDER,
   FVSB_GOOGLE_CLIENT_ID:env.FVSB_REPORT_CLIENT_ID,
   FVSB_GOOGLE_CLIENT_SECRET:env.FVSB_REPORT_CLIENT_SECRET,
   FVSB_GOOGLE_REFRESH_TOKEN:env.FVSB_REPORT_REFRESH_TOKEN
 }:env,request);
 if(!session)return {message:'ยังไม่ได้เชื่อม Google Drive',reports:[]};
 const {root,call,verify,download}=session;
 const drive='https://www.googleapis.com/drive/v3/files';
 await verify(root);
 const list=(q,fields,pageToken)=>call(drive+'?'+new URLSearchParams({q:q+' and trashed=false',fields:'nextPageToken,files('+fields+')',pageSize:100,...(pageToken?{pageToken}:{})}));
 const dirs=await list("'"+root+"' in parents and name='Crew medical report' and mimeType='application/vnd.google-apps.folder'",'id');
 if(dirs.nextPageToken||dirs.files.length!==1)throw Error('Report folder unavailable');
 const folder=dirs.files[0].id;
 if(env.FVSB_REPORT_FOLDER&&folder!==env.FVSB_REPORT_FOLDER)throw Error('Report folder mismatch');
 await verify(folder);
 const matches=directoryMatches(state,roster.rows);
 const reports=[];
 let pageToken,skipped=0,budget=4,pending=0,checked=0;
 do{
   const page=await list("'"+folder+"' in parents",'id,name,version,modifiedTime,mimeType,ownedByMe,shared,size',pageToken);
   pageToken=page.nextPageToken;
   for(const file of page.files){
     if(file.shared!==false||!file.ownedByMe||file.mimeType!=='application/pdf'||!file.version||!(Number(file.size)>0&&Number(file.size)<=24000000)){skipped++;continue;}
     checked++;
     const source=file.id+':'+file.version;
     const reviewed=state.documents.find(d=>d.reportSource===file.id+':reviewed');
     if(reviewed&&Date.parse(file.modifiedTime)<=Date.parse(reviewed.createdAt))continue;
     const existing=state.documents.filter(d=>d.reportSource===source);
     for(const old of existing){
       const m=matches.find(v=>v?.name===old.reportName);
       if(!old.personId&&m?.personId)reports.push({...m,source,expiry:old.expiry,kor5:old.kor5,exam:old.issuedOn,scanned:old.reportScanned});
     }
     if(existing.some(d=>d.reportScanned))continue;
     const named=namedReport(file.name,matches);
     if(file.name&&/\bexp[. ]|_exp[. ]/i.test(file.name)&&!named){skipped++;continue;}
     if(budget<=0){
       pending++;
       continue;
     }
     budget--;
     try{
       const text=await read(await download(file.id));
       const dates=medicalDates(text,named);
       const embedded=identifyReport(text,roster.rows,matches,true);
       if(named&&embedded&&named.name!==embedded.name){skipped++;continue;}
       const identity=named||embedded;
       if(!identity||!dates.length){skipped++;continue;}
       for(const date of dates)reports.push({...identity,...date,source,scanned:true});
     }catch{
       skipped++;
     }

   }
 }while(pageToken);
 return {reports,pending,checked,message:pending?'กำลังอ่าน PDF · เหลือ '+pending+' ไฟล์':skipped?'ตรวจสอบไฟล์ Medical report อีกครั้ง '+skipped+' ไฟล์':''};
}

// Import only reviewed expiry metadata. Never accept file contents or task state.
export function reviewedBatch(state,roster,batch){
 if(batch?.format!=='fv-medical-1'||!Array.isArray(batch.files)||!batch.files.length||batch.files.length>100)throw Error();
 const matches=directoryMatches(state,roster.rows),reports=[],seen=new Set();
 let pendingNames=0;
 for(const entry of batch.files){
   const {id,name,annual,certificate}=entry;
   if(typeof id!=='string'||!/^[\w-]{10,100}$/.test(id)||seen.has(id)||typeof name!=='string'||name.length>120||!key(name).includes(' '))throw Error();
   seen.add(id);
   const normalized=key(name);
   const match=matches.find(m=>m?.name===normalized);
   if(!match)pendingNames++;
   if(!annual&&!certificate)throw Error();
   for(const [kor5,expiry] of [[false,annual],[true,certificate]]){
     if(!expiry)continue;
     if(typeof expiry!=='string'||!examLimit(expiry))throw Error();
     const old=state.documents.find(d=>d.reportSource?.split(':')[0]===id&&!!d.kor5===kor5);
     if(old&&(old.reportName!==normalized||old.personId&&old.personId!==match?.personId))throw Error();
     if(old?.expiry===expiry&&old.personId===(match?.personId||''))continue;
     reports.push({source:id+':reviewed',name:normalized,personId:match?.personId||'',kor5,expiry,scanned:true});
   }
 }
 return {reports,message:'ตรวจแล้ว '+seen.size+' ไฟล์ · จับคู่ '+(seen.size-pendingNames)+' · รอจับคู่ '+pendingNames+' · อัปเดตวันหมดอายุ '+reports.length+' รายการ'};
}
