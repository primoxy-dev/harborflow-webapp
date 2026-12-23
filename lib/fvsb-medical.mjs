export const programs=['Medco 1 < 40 years','Medco 2 ≥ 40 years'];
export function ageProgram(row,on){
 const year=Number(row[5]),day=Number(row[3]);
 const month=Number(row[4])||'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(String(row[4]).toLowerCase().slice(0,3))+1;
 if(!/^20\d\d-\d\d-\d\d$/.test(on)||!Number.isInteger(year)||year<1900||!month||!day)return '';
 const dob=new Date(Date.UTC(year,month-1,day));
 if(dob.getUTCMonth()+1!==month||dob.getUTCDate()!==day)return '';
 const age=Number(on.slice(0,4))-year-Number(on.slice(5)<dob.toISOString().slice(5,10));
 return age<0||age>120?'':programs[Number(age>=40)];
}
export const hospital='Phyathai 2 Hospital';
export function expiryWarning(status){
 if(!status.expiry||status.label==='ยังไม่หมดอายุ')return '';
 return status.label.startsWith('เหลือ ')?'ใกล้หมดอายุ · '+status.label:status.label;
}
export function medicalDate(iso){
 return iso?iso.slice(8)+' '+('Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[Number(iso.slice(5,7))-1])+' '+iso.slice(0,4):'—';
}
export function examLimit(examDate,kor5=false){
 if(!/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(examDate))return '';
 const dt=new Date(examDate+'T00:00:00Z');
 if(!Number.isFinite(+dt)||dt.toISOString().slice(0,10)!==examDate)return '';
 dt.setUTCFullYear(dt.getUTCFullYear()+(kor5?2:1));
 dt.setUTCDate(dt.getUTCDate()-1);
 return dt.toISOString().slice(0,10);
}
export function reportStatus(documents,personId,today,rotationDate,kor5=false){
 const report=documents.filter(d=>d.personId===personId&&d.kind==='Medical'&&!!d.kor5===kor5&&d.expiry&&(!d.issuedOn||d.issuedOn<=today))
  .sort((a,b)=>b.expiry.localeCompare(a.expiry))[0];
 if(!report)return {label:'ยังไม่มีวันหมดอายุ',valid:false};
 const expiry=report.expiry;
 if(expiry<today)return {label:'หมดอายุแล้ว',expiry,valid:false};
 if(expiry<rotationDate)return {label:'หมดอายุก่อนวันเดินทาง',expiry,valid:false};
 const days=Math.round((Date.parse(expiry)-Date.parse(today))/86400000);
 return {label:days===0?'หมดอายุวันนี้':days<=90?'เหลือ '+days+' วัน':'ยังไม่หมดอายุ',expiry,valid:true};
}

export const headers=['Name','Appointment Date','Program','คร 5','Hotel / Date','Traveling Date & Flght','Remark'];
const join=values=>values.filter(Boolean).join(' ');
export function medicalRows(s,year){
 const rows=[];
 for(const visit of s.bookings){
  if(visit.type!=='Medical'||!visit.details?.program||visit.status==='Cancelled'||visit.date.slice(0,4)!==String(year))continue;
  const m=s.movements.find(x=>x.id===visit.movementId&&x.active&&x.direction===s.policy.hiDirection&&x.rotationId===visit.rotationId);
  if(!m)continue;
  const person=s.people.find(p=>p.id===m.personId);
  if(!person)continue;
  const linked=s.bookings.filter(b=>b.rotationId===m.rotationId&&b.status!=='Cancelled'&&(b.movementId===m.id||b.members?.includes(m.id)));
  const lines=(type,fmt)=>linked.filter(b=>b.type===type).sort((a,b)=>a.date.localeCompare(b.date)).map(b=>fmt(b,b.details||{})).filter(Boolean).join('\n');
  const stay=m.noHotel?'':lines('Hotel',(b,d)=>join([b.vendor,d.checkIn||b.date,d.checkOut&&'– '+d.checkOut]));
  const flight=m.flightMode==='home'?'':lines('Flight',(b,d)=>{
   const invoice=s.financial?.find(f=>f.bookingId===b.id&&f.cue?.flightDetails);
   return join([b.date,d.flightNo||invoice?.cue.flightDetails,d.origin,d.destination,b.time,d.arrivalTime]);
  });
  const transfer=lines('Transportation',(b,d)=>join([b.date,b.time,d.pickup,d.destination&&'→ '+d.destination,d.provider]));
  rows.push({id:visit.id,values:[person.name,join([visit.date,visit.time]),visit.details.program,visit.details.kor5,stay,flight,[transfer,visit.remarks].filter(Boolean).join('\n')]});
 }
 return rows.sort((a,b)=>a.values[1].localeCompare(b.values[1])||a.id.localeCompare(b.id));
}
