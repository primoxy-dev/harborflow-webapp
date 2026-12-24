export const sections=[
 ['Flight Booking',['Flight']],['Hotel & Transportation',['Hotel','Transportation','Meals']],
 ['Medical',['Medical']],['Training',['Training']],['Visa & Work Permit',['Visa','Work Permit']]
];
// The rendered checklist and progress use the same rows. Empty flight slots
// are visible unchecked until the detailed workflow is generated.
function checksFor(types,tasks,applicable){
 if(types.includes('Hotel')){
   if(!applicable)return [];
   const match=(kind,pattern)=>tasks.find(t=>t.service===kind||pattern?.test(t.key))||tasks.find(t=>t.serviceCheck===kind);
   return [match('HotelMail',/:(thai-inbound-Hotel-request|hotel-step-rooming)$/),match('Hotel'),match('Transportation')];
 }
 if(types.includes('Flight')){
   if(!applicable)return [];
   return [
     tasks.find(t=>/:(thai-inbound-Flight-request|flight-step-request)$/.test(t.key)),
     tasks.find(t=>/:(thai-inbound-Flight-terms|flight-step-options)$/.test(t.key)),
     tasks.find(t=>t.service==='Flight'),
     tasks.find(t=>/:(thai-inbound-Flight-ticket|flight-step-ticket)$/.test(t.key))
   ];
 }
 return tasks.filter(t=>t.service||t.evidence||/medical-step-(request|notify)$/.test(t.key)||/:training-(cost|ref)$/.test(t.key))
   .sort((a,b)=>Number(b.key?.endsWith('medical-step-request'))-Number(a.key?.endsWith('medical-step-request')));
}
export function individualServices(s,row,done,grant={}){
 const {m}=row;
 const active=s.tasks.filter(t=>t.rotationId===m.rotationId&&t.movementId===m.id&&!t.withdrawn&&!['Cancelled','Not Applicable'].includes(t.status));
 return sections.map(([title,types])=>{
   const tasks=active.filter(t=>types.includes(t.service)||types.includes(t.serviceCheck)||types.includes('Hotel')&&t.serviceCheck==='HotelMail'||types.includes(t.workflow)||types.includes(t.evidence)||(types.includes('Visa')&&t.evidence==='Urgent Work Permit'));
   const records=s.bookings.filter(b=>b.rotationId===m.rotationId&&b.status!=='Cancelled'&&types.includes(b.type)&&(b.movementId===m.id||b.members?.includes(m.id)));
   if(types.includes('Flight')&&m.flightMode){
     return {title,types,checks:[],records,applicable:true,restricted:false,complete:1,total:1,finished:true,mode:m.flightMode};
   }
   const required=types.some(type=>m.services?.includes(type)&&!m.exceptions?.skipServices?.includes(type));
   const restricted=(types.includes('Medical')&&grant.medical===false)||(types.includes('Visa')&&grant.personal===false);
   if(types.includes('Medical')&&m.direction&&m.direction===s.policy?.hoDirection)
     return {title,types,checks:[],records:[],applicable:false,restricted,complete:0,total:0,finished:false};
   const applicable=required||tasks.length>0||records.length>0;
   const noHotel=types.includes('Hotel')&&m.noHotel&&m.direction===s.policy?.hiDirection;
   const checks=restricted?[]:checksFor(types,tasks,applicable).slice(noHotel?2:0);
   const total=checks.length;
   const complete=checks.filter(t=>t&&done(t)).length;
   return {title,types,checks,records,applicable,restricted,complete,total,finished:total>0&&complete===total};
 });
}
export function transportDefaults(records,date,noHotel=false,code='HO'){
 const hotels=noHotel?[]:records.filter(b=>b.type==='Hotel'&&b.status!=='Cancelled'&&b.vendor?.trim());
 if(code==='HI'){
   const names=[...new Set(hotels.map(b=>b.vendor.trim()))];
   const destinations=new Map([['BKK','BKK'],['DMK','DMK']]);
   if(!names.length)destinations.set('โรงแรม','โรงแรม');
   for(const name of names)destinations.set(name,'โรงแรม · '+name);
   destinations.set('Phyathai 2 Hospital','Phyathai 2 Hospital');
   return {pickup:'U-Tapao',destination:'',destinations:Object.fromEntries(destinations)};
 }
 const departures=hotels.filter(b=>b.details?.checkOut===date);
 const names=new Set((departures.length?departures:hotels).map(b=>b.vendor.trim()));
 return {pickup:names.size===1?[...names][0]:'',destination:'U-Tapao'};
}
export function checkProgress(items){
 const total=items.reduce((n,s)=>n+s.total,0);
 const n=items.reduce((n,s)=>n+s.complete,0);
 return {n,total,complete:total>0&&n===total};
}
const airports={BFV:'บุรีรัมย์',DMK:'ดอนเมือง',BKK:'สุวรรณภูมิ',KKC:'ขอนแก่น',HKT:'ภูเก็ต',HDY:'หาดใหญ่',CNX:'เชียงใหม่',UTH:'อุดรธานี',UBP:'อุบลราชธานี',CEI:'เชียงราย',CJM:'ชุมพร',URT:'สุราษฎร์ธานี',NST:'นครศรีธรรมราช',TST:'ตรัง',KBV:'กระบี่',NAK:'นครราชสีมา',USM:'สมุย',LPT:'ลำปาง',PHS:'พิษณุโลก',UTP:'อู่ตะเภา',MNL:'มะนิลา',BOM:'มุมไบ',KUL:'กัวลาลัมเปอร์',SIN:'ชางงี'};
function airportLabel(value){
 const code=String(value||'').trim().toUpperCase();
 if(code==='BKK/DMK')return ['BKK','DMK'].map(airportLabel).join(' หรือ ');
 return Object.hasOwn(airports,code)?code+' ('+airports[code]+')':value||'รอยืนยัน';
}
export function airportLeg(code,nearest){
 const raw=String(nearest||'').trim().toUpperCase();
 // A pair of Bangkok airport options is one endpoint, not a confirmed airport.
 const flexible=raw.replace(/\s+/g,'').replace(/[–—→]/g,'-').replace(/DMK\/BKK/g,'BKK/DMK');
 const round=flexible.match(/^([A-Z]{3})-BKK\/DMK&BKK\/DMK-\1$/)
   ||flexible.match(/^BKK\/DMK-([A-Z]{3})&\1-BKK\/DMK$/);
 if(round&&!['BKK','DMK'].includes(round[1])){
   return code==='HO'?{origin:round[1],destination:'BKK/DMK'}:{origin:'BKK/DMK',destination:round[1]};
 }
 const pair=raw.match(/^([A-Z]{3})\s*[-–→]\s*([A-Z]{3})\s*(?:&|\/)\s*\2\s*[-–→]\s*\1$/);
 if(pair&&pair[1]!==pair[2]){
   const home=['BKK','DMK','UTP'].includes(pair[1])&&!['BKK','DMK','UTP'].includes(pair[2])?2:1;
   const from=code==='HO'?home:3-home;
   return {origin:pair[from],destination:pair[3-from]};
 }
 return code==='HO'?{origin:nearest}:{destination:nearest};
}
export function routeDiffers(leg,details={}){
 return Object.entries(leg).some(([key,value])=>{
   const booked=details?.[key]?.trim().toUpperCase();
   if(!value||!booked)return false;
   return value==='BKK/DMK'?!['BKK','DMK','BKK/DMK','DMK/BKK'].includes(booked):value.trim().toUpperCase()!==booked;
 });
}
export function routeText(code,nearest,details={}){
 const leg=airportLeg(code,nearest);
 return [details.origin||leg.origin,details.destination||leg.destination].map(airportLabel).join(' → ');
}
export function passengerTicket(b,id){
 const own=b.travellers?.find(t=>t.movementId===id);
 const details=b.details||{};
 return {pnr:own?.pnr||details.pnr||'—',ref:own?.travelCue||details.travelCue||'—'};
}

export function parseFlightLine(value){
 const m=String(value||'').trim().toUpperCase().match(/^([A-Z0-9]{2})\s*(\d{1,4}[A-Z]?)\s+([A-Z]{3})\s+([A-Z]{3})\s+([01]\d|2[0-3]):?([0-5]\d)\s+([01]\d|2[0-3]):?([0-5]\d)$/);
 if(!m||m[3]===m[4])return null;
 return {flightNo:m[1]+m[2],origin:m[3],destination:m[4],time:m[5]+':'+m[6],arrivalTime:m[7]+':'+m[8]};
}

export function flightWindow(date,code,leg,selectedDays=[]){
 const days=code==='HO'?[...new Set(selectedDays)].sort():[0,1].map(n=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10));
 const home=code==='HO'?leg.origin:leg.destination;
 const matches=({date,line})=>{
   const [,from,to]=line.split(' ');
   const [local,hub]=code==='HO'?[from,to]:[to,from];
   return days.includes(date)&&local===home&&['BKK','DMK'].includes(hub);
 };
 return {days,matches};
}
export function flightOptionText(option){
 const day=new Date(option.date+'T00:00:00Z').toUTCString().slice(0,11).replace(',','').toUpperCase();
 return day+' '+option.line;
}
// Travel Cue often omits the year or repeats only the flight details after //.
export function flightOptionsFromText(text,date){
 if(!/^20\d\d-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date)))return [];
 const result=[];
 let current=date;
 for(const part of String(text).toUpperCase().split(/\/\/|[\r\n]+/).map(s=>s.trim()).filter(Boolean)){
   const prefix=part.match(/^(?:(MON|TUE|WED|THU|FRI|SAT|SUN)\s+)?(\d{1,2})\s+([A-Z]{3})\s+/);
   if(prefix){
     const month='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ').indexOf(prefix[3]);
     if(month<0)return [];
     const year=Number(date.slice(0,4));
     const nearest=[year,year-1,year+1].map(y=>new Date(Date.UTC(y,month,Number(prefix[2]))))
       .sort((a,b)=>Math.abs(a-Date.parse(date))-Math.abs(b-Date.parse(date)))[0];
     if(nearest.getUTCMonth()!==month||prefix[1]&&nearest.toUTCString().slice(0,3).toUpperCase()!==prefix[1])return [];
     current=nearest.toISOString().slice(0,10);
   }
   const flight=parseFlightLine(part.slice(prefix?.[0].length||0));
   if(!flight)return [];
   const line=[flight.flightNo,flight.origin,flight.destination,flight.time,flight.arrivalTime].join(' ').replaceAll(':','');
   result.push({date:current,line});
 }
 return result;
}

export function flightTickets(documents,taskId){
 return documents.filter(d=>taskId&&d.taskId===taskId&&d.file&&d.kind==='Personal'&&(!d.category||d.category==='personal'));
}
export function ticketBooking(b,f){
 if(!f?.flightNo||!f.origin||!f.destination||!f.date||!f.time||!f.arrivalTime)return b;
 const details={...b.details};
 if(details.flightNo&&details.flightNo!==f.flightNo)return b;
 for(const k of ['origin','destination','arrivalTime','airline','flightNo','pnr','travelCue']){
   if(!details[k]&&f[k])details[k]=f[k];
 }
 return {...b,details,date:b.time||b.details?.flightNo?b.date:f.date,time:b.time||f.time};
}

const invoiceMonths='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
export function invoiceFlightText(value=''){
 return value.trim().replace(/^ADD\s*(?:→|->|-)\s*ONS$/i,'').replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g,(iso,y,m,d)=>{
   const day=new Date(iso+'T00:00:00Z');
   return Number.isFinite(+day)&&day.toISOString().startsWith(iso)?[d,invoiceMonths[Number(m)-1],y].join('.'):iso;
 });
}
export function invoiceFlight(b,saved='',ticket){
 const d=b.details||{};
 const f=ticket?.flightNo&&(!d.flightNo||ticket.flightNo===d.flightNo||ticket.origin&&ticket.destination&&ticket.date&&ticket.time&&ticket.arrivalTime)?ticket:null;
 const manual=invoiceFlightText(saved);
 if(manual&&!/^\d{2}\.[A-Z]{3}\.\d{4}$/.test(manual))return manual;
 const leg=f&&d.flightNo===f.flightNo?{...d,...f}:f||d;
 const route=[leg.origin,leg.destination].filter(Boolean).join(' → ');
 const times=[f?.time||b.time,leg.arrivalTime].filter(Boolean).join('–');
 const airline=leg.airline||(!f||f.flightNo===d.flightNo?d.airline:'');
 if(!leg.flightNo&&!route&&!times)return manual;
 return invoiceFlightText([airline,leg.flightNo,route,f?f.date:b.date,times].filter(Boolean).join(' · '));
}
