export const sections=[
 ['Flight Booking',['Flight']],['Hotel & Transportation',['Hotel','Transportation','Meals']],
 ['Training',['Training']],['Medical',['Medical']],['Visa & Work Permit',['Visa','Work Permit']]
];
export function individualServices(s,row,done){
 const {m}=row;
 const active=s.tasks.filter(t=>t.rotationId===m.rotationId&&t.movementId===m.id&&!t.withdrawn&&!['Cancelled','Not Applicable'].includes(t.status));
 return sections.map(([title,types])=>{
   const tasks=active.filter(t=>types.includes(t.service)||types.includes(t.workflow)||types.includes(t.evidence)||(types.includes('Visa')&&t.evidence==='Urgent Work Permit'));
   const records=s.bookings.filter(b=>b.rotationId===m.rotationId&&b.status!=='Cancelled'&&types.includes(b.type)&&(b.movementId===m.id||b.members?.includes(m.id)));
   const required=types.some(type=>m.services?.includes(type)&&!m.exceptions?.skipServices?.includes(type));
   // A booking confirmation alone does not verify the route or receipt of an E-ticket.
   const flight=types.includes('Flight')&&tasks.some(t=>t.service==='Flight');
   const missing=flight?['list|verify','ticket'].filter(part=>!tasks.some(t=>new RegExp(':(?:flight-step|thai-inbound-Flight)-(?:'+part+')$').test(t.key))).length:0;
   const total=tasks.length+records.length+missing;
   const complete=tasks.filter(done).length+records.filter(b=>['Completed','Confirmed'].includes(b.status)).length;
   return {title,types,tasks,records,applicable:required||total>0,complete,total,finished:total>0&&complete===total};
 });
}
const airports={BFV:'บุรีรัมย์',DMK:'ดอนเมือง',BKK:'สุวรรณภูมิ',KKC:'ขอนแก่น',HKT:'ภูเก็ต',HDY:'หาดใหญ่',CNX:'เชียงใหม่',UTH:'อุดรธานี',UBP:'อุบลราชธานี',CEI:'เชียงราย',CJM:'ชุมพร',URT:'สุราษฎร์ธานี',NST:'นครศรีธรรมราช',TST:'ตรัง',KBV:'กระบี่',NAK:'นครราชสีมา',USM:'สมุย',LPT:'ลำปาง',PHS:'พิษณุโลก',UTP:'อู่ตะเภา',MNL:'มะนิลา',BOM:'มุมไบ',KUL:'กัวลาลัมเปอร์',SIN:'ชางงี'};
function airportLabel(value){
 const code=String(value||'').trim().toUpperCase();
 return Object.hasOwn(airports,code)?code+' ('+airports[code]+')':value||'รอยืนยัน';
}
export function routeText(code,nearest,details={}){
 return [details.origin||(code==='HO'?nearest:''),details.destination||(code==='HI'?nearest:'')].map(airportLabel).join(' → ');
}
export function passengerTicket(b,id){
 const own=b.travellers?.find(t=>t.movementId===id);
 const details=b.details||{};
 return {pnr:own?.pnr||details.pnr||'—',ref:own?.travelCue||details.travelCue||'—'};
}
