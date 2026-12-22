import {ordinal,plannerNumbers} from './fvsb-planning.mjs';
import {formattedBody,hotelLabels,isHotel} from './fvsb-hotel.mjs';
import {mailRecipientAddresses} from './mail-recipients.mjs';

export function flightHeaders(settings={},rotationDate,rotationId){
  const {quoteRecipients,defaultCc}=settings;
  const rotation=settings.rotations?.find(r=>rotationId?r.id===rotationId:r.date===rotationDate);
  const number=rotation&&plannerNumbers(settings).get(rotation.id)?.number;
  const on=dayLabel(rotation?.date||rotationDate).replace(/ 20(\d{2})$/, "'$1");
  let cc=quoteRecipients?.cc?.trim();
  if(!cc){
    try{
      const admins=mailRecipientAddresses(defaultCc||'').filter(a=>/^fvsb-admin[.]tha@/i.test(a));
      if(admins.length===1)cc=admins[0];
    }catch{}
  }
  return {to:quoteRecipients?.to?.trim()||'',cc:cc||'',
    subject:"FSO Suksan Salamander / Flight reservation of "+(number?ordinal(number)+' ':'')+'crew change on '+on};
}


import {flightOptionText} from './fvsb-service-flow.mjs';
export function quoteChoices(s,rotationId,primary,bookingsOnly=false){
  const people=new Map(s.people.map(p=>[p.id,p]));
  return s.movements.filter(m=>m.active&&m.rotationId===rotationId&&!m.flightMode)
    .sort((a,b)=>Number(b.id===primary)-Number(a.id===primary)).flatMap(m=>{
      const selected=m.flightOptions?.filter(x=>x.selected);
      if(!bookingsOnly&&selected?.length)return [{movementId:m.id,bookingId:'',name:people.get(m.personId)?.name||'',direction:m.direction,
        option:selected.map(flightOptionText).join(' // '),version:'picked-'+m.flightOptionVersion,picked:true}];
      const flights=s.bookings.filter(b=>b.rotationId===rotationId&&b.type==='Flight'&&b.status!=='Cancelled'&&
        (b.movementId===m.id||b.members?.includes(m.id)));
      return (flights.length?flights:[null]).map(b=>{
        const d=b?.details||{};
        const passenger=b?.travellers?.find(t=>t.movementId===m.id);
        const index=b?.members?.length?b.members.indexOf(m.id):0;
        const options=passenger?.option||d.options?.split('\n')[index]||'';
        const day=b?.date?new Date(b.date+'T00:00:00Z') :null;
        const prefix=day?day.toUTCString().slice(0,11).replace(',','').toUpperCase():'';
        const route=options||[d.flightNo,d.origin,d.destination,b?.time,d.arrivalTime].filter(Boolean).join(' ');
        const text=route.trim().toUpperCase().replace(/\b(\d\d):(\d\d)\b/g,'$1$2').replace(/\s*\/\/\s*/g,' // ');
        const option=text&&prefix&&!/^(MON|TUE|WED|THU|FRI|SAT|SUN|\d{4}-)/.test(text)?prefix+' '+text:text;
        return {movementId:m.id,bookingId:b?.id||'',name:people.get(m.personId)?.name||'',direction:m.direction,option,version:b?.version||0};
      });
    });
}
export function quoteBody(rows){
  const groups=new Map();
  for(const row of rows){
    if(!groups.has(row.movementId))groups.set(row.movementId,{name:row.name,options:[]});
    const list=groups.get(row.movementId).options;
    const option=row.option.trim();
    if(option&&!list.includes(option))list.push(option);
  }
  return 'Good day,\n\nKindly arrange the flights as per below.'+[...groups.values()].map(({name,options},i)=>{
    const upper=name.trim().toUpperCase().replace(/^(MR|MS|MRS|DR)\s+/,'$1. ');
    const title=/^(MR|MS|MRS|DR|MISS|CAPT)\.?\s/.test(upper)?'':'MR. ';
    return '\n\n'+(i+1)+'. '+title+upper+'\n\n'+(options.join('\n')||'[Flight details]');
  }).join('');
}

export function withDefaultCc(defaults,existing=''){
  if(!defaults)return existing;
  const unique=new Map();
  for(const list of [defaults,existing]){
    for(const part of (list||'').split(/[;\r\n]+/)){
      if(!part.trim())continue;
      let addresses;
      try{addresses=mailRecipientAddresses(part);}
      catch{addresses=[part.trim()];} // Keep invalid user input visible for correction.
      for(const address of addresses){
        const key=address.toLowerCase();
        if(!unique.has(key))unique.set(key,address);
      }
    }
  }
  return [...unique.values()].join('; ');
}

export const emailTemplates = {
  'hi-leaving':{label:'HI · Chopper Manifest (Leaving)',files:['manifest']},
  'ho-joining':{label:'HO · Chopper Manifest (Joining)',files:['manifest']},
  'crew-list':{label:'ขอหรือทบทวน Crew List',role:'inbound'},
  'rotation-plan':{label:'แจ้งแผนรอบ Crew Change'},
  'vessel-brief':{label:'สรุป Sign-on / Sign-off ถึงเรือ',role:'vessel'},
  followup:{label:'ติดตาม Checklist และความพร้อม'},
  'flight-request':{label:'ขอราคา และ รายละเอียดเที่ยวบิน',role:'flight'},
  'flight-reconfirm':{label:'ขอการยืนยันราคา และ เที่ยวบินล่าสุด',role:'flight'},
  'flight-issue':{label:'ยืนยันออกเอกสารเที่ยวบิน',role:'flight'},
  hotel:{label:'โรงแรม · เลือกตามการจอง'},
  ...Object.fromEntries(Object.entries(hotelLabels).map(([id,label])=>['hotel-'+id,{label}])) ,
  transportation:{label:'Transportation · ร่างเปล่า'},
  transfer:{label:'ยืนยันรถรับส่ง',role:'transfer'},
  'inbound-ticket':{label:'แจ้ง E-ticket ขาขึ้น',files:['ticket'],direction:'Inbound'},
  manifest:{label:'แจ้ง Helicopter Manifest',files:['manifest']},
  'outbound-travel':{label:'แจ้ง E-ticket + Manifest ขาลง',files:['ticket','manifest'],direction:'Outbound'},
  costs:{label:'ขอใบแจ้งหนี้และกระทบยอด'},
  close:{label:'แจ้งปิดรอบ Crew Change'}
};
export const emailTemplatesByStep = [
  ['crew-list','ho-joining','hi-leaving'],['rotation-plan','vessel-brief'],['vessel-brief','manifest'],
  ['followup','flight-request'],['flight-request','flight-reconfirm','flight-issue','hotel',...Object.keys(hotelLabels).map(k=>'hotel-'+k),'transfer','transportation','followup','inbound-ticket','manifest','outbound-travel'],
  ['followup','inbound-ticket','manifest','outbound-travel'],
  ['vessel-brief','manifest','outbound-travel'],['costs'],['close','vessel-brief']
];
const labelForFile={attachment:'Attachment',ticket:'E-ticket',manifest:'Helicopter Manifest'};
const asLine=value=>String(value ?? '').replace(/[\r\n]+/g,' ').trim();
const dayLabel=value=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
  .format(new Date(value+'T00:00:00Z'));

export const isCrewManifest=t=>t==='ho-joining'||t==='hi-leaving';
export const manifestDirection=(policy,t)=>t==='hi-leaving'?policy.hiDirection:policy.hoDirection;
const leavingSubject="FSO Suksan Salamander / crew change chopper manifest on {{date}} (leaving)";
const leavingBody=[
  'Dear Khun {{firstName}},',
  'The chopper manifest of crew change date on {{bodyDate}} is attached for your reference.',
  'The working onboard confirmation letter will be issued by FPSO Ventures.',
  'Please be guided.'
].join('\n\n');

export const joiningSubject="FSO Suksan Salamander / crew change chopper manifest on {{date}} (joining)";
export const joiningBody=[
  'Dear Khun {{firstName}},',
  'The chopper manifest of crew change date on {{bodyDate}} is attached for your reference.',
  'The joining confirmation letter will be issued by FPSO Ventures.',
  'Please be guided.',
  '**Note : any personnel who develop flu symptoms or show signs of illness during check-in screening or self-declaration will not be allowed to board the aircraft / marine vessel unless the availability of offshore isolation room on FSO is confirmed.**'
].join('\n\n');

const cleanName=value=>asLine(value).normalize('NFKC').replace(/^(?:mr|mrs|ms|miss|khun|capt)\.?\s+/i,'').replace(/\s+/g,' ').trim();
export function rosterRow(roster,person,airportPeople){
  const name=cleanName(person?.name).toLowerCase();
  let rows=(roster?.rows||[]).filter(row=>name&&cleanName(row[1]).toLowerCase()===name);
  // Only suggest airport data on an unambiguous reversed name. Email stays exact.
  if(!rows.length&&airportPeople){
    const words=value=>cleanName(value).toLowerCase().split(' ');
    const [family,given,...extra]=words(name);
    if(family&&given&&family!==given&&extra.length<=1){
      const pair=value=>{
        const [a,b]=words(value);
        return a===given&&b===family||a===family&&b===given;
      };
      const possible=(roster?.rows||[]).filter(row=>pair(row[1]));
      const reversed=possible.filter(row=>words(row[1]).length===2&&words(row[1])[0]===given);
      if(reversed.length&&(possible.length!==1||airportPeople.some(p=>p!==person&&pair(p.name))))
        throw Error("พบหลายชื่อที่ใกล้เคียงกัน กรุณาตรวจสอบ Crew's details");
      rows=reversed;
    }
  }
  if(rows.length!==1)throw Error(rows.length?"พบชื่อซ้ำใน Crew's details":"ไม่พบชื่อใน Crew's details");
  return rows[0];
}
export function airportMatch(roster,person,people=[]){
  const row=rosterRow(roster,person,people);
  const suggested=cleanName(row[1]).toLowerCase()!==cleanName(person.name).toLowerCase();
  return {airport:asLine(row[7]||''),...(suggested?{suggestedName:asLine(row[1])}:{})};
}
export function crewAirport(roster,person){return airportMatch(roster,person).airport;}
export function crewTelephone(roster,person){
  try{return asLine(rosterRow(roster,person)[9]||'');}catch{return '';}
}
export function crewRecipient(roster,person){
  const row=rosterRow(roster,person);
  let addresses=[];
  try{addresses=mailRecipientAddresses(row[10]||'');}catch{}
  if(addresses.length!==1)throw Error("กรุณาตรวจสอบ EMAIL ใน Crew's details ให้เหลือหนึ่งที่อยู่");
  return addresses[0];
}
export function joiningFields(rotationDate,person){
  const date=dayLabel(rotationDate).replace(/ (\d{2})(\d{2})$/,"'$2");
  return {date,bodyDate:date.replace("'",'’'),firstName:cleanName(person?.name).split(' ')[0]||'[Name]'};
}
export function joiningDraft(rotationDate,person,source={},template='ho-joining'){
  const leaving=template==='hi-leaving';
  const values=joiningFields(rotationDate,person);
  const fill=str=>str.replace(/\{\{(date|bodyDate|firstName)\}\}/g,(_,key)=>values[key]);
  return {to:'',cc:source.cc||'',bcc:source.bcc||'',subject:fill(source.subject||(leaving?leavingSubject:joiningSubject)),body:fill(source.body||(leaving?leavingBody:joiningBody))};
}
export function joiningTemplate(rotationDate,person,draft){
  const {date,bodyDate,firstName}=joiningFields(rotationDate,person);
  const replaceDates=text=>text.replaceAll(date,'{{date}}').replaceAll(bodyDate,'{{bodyDate}}');
  return {to:'',subject:replaceDates(draft.subject),body:replaceDates(draft.body).replace('Dear Khun '+firstName+',','Dear Khun {{firstName}},')};
}

function itinerary(flight) {
  if (!flight) return 'Flight details pending confirmation.';
  const details=flight.details || {};
  const route=[details.origin,details.destination].map(asLine).filter(Boolean).join(' → ');
  const timing=[flight.time,details.arrivalTime].map(asLine).filter(Boolean).join('–');
  return [flight.date && 'Flight date: '+dayLabel(flight.date),details.flightNo && 'Flight: '+asLine(details.flightNo),
    route && 'Route: '+route,timing && 'Time: '+timing,flight.reference && 'Booking reference: '+asLine(flight.reference),
    !['Confirmed','Completed'].includes(flight.status) && 'Booking status: '+asLine(flight.status)].filter(Boolean).join('\n');
}

export function composeRotationEmail({mailSettings,rotationId,template,rotationDate,movement,person,flight,contacts=[],roster=[]}) {
  if(template==='transportation')return {to:'',cc:'',bcc:'',subject:'',body:''};
  if(isCrewManifest(template))return joiningDraft(rotationDate,person,{},template);
  const vessel='FSO Suksan Salamander';
  const on=dayLabel(rotationDate);
  const outbound=movement?.direction==='Outbound';
  const contactRole=template==='crew-list' && outbound?'outbound':emailTemplates[template]?.role;
  const contact=contacts.find(item=>contactRole && item.workflowRole===contactRole);
  const vendor=['flight-request','flight-reconfirm','flight-issue','hotel','transfer'].includes(template);
  const greeting=contact?.name?'Dear '+asLine(contact.name)+',':person?.name && !vendor?'Dear '+asLine(person.name)+',':'Dear team,';
  const guest=person?.name?asLine(person.name):'the selected personnel';
  const directions=['Inbound','Outbound'].map(direction=>direction+'\n'+
    (roster.filter(member=>member.direction===direction).map(member=>[
      '- '+asLine(member.name)+(member.position?' · '+asLine(member.position):''),...(member.flights || []).map(flight=>itinerary(flight).replace(/\n/g,' · '))
    ].join('\n')).join('\n') || 'Pending'));
  const intro='Crew change date: '+on;
  const specific={
    'crew-list':['Crew list request', 'Please share the '+(movement?outbound?'sign-off':'sign-on':'sign-on and sign-off')+' crew list and flag any changes.'],
    'rotation-plan':['Crew change plan','Please review the proposed rotation date and personnel list.\n\n'+directions.join('\n\n')],
    'vessel-brief':['Crew change briefing','Please review the crew change plan via U-Tapao below.\n\n'+directions.join('\n\n')],
    followup:['Readiness follow-up','Please confirm the status of the outstanding checklist items and share any missing evidence.'],
    hotel:['Hotel confirmation','Please confirm the hotel booking and check-in details for '+guest+'.'],
    transfer:['Ground transfer','Please confirm the pick-up time and meeting point for '+guest+'.'],
    'flight-request':['Flight reservation request','Please send flight options, fare, and change and cancellation terms for '+(person?.name?asLine(person.name):'the selected personnel')+'.\n\n'+itinerary(flight)],
    'flight-reconfirm':['Please reconfirm flight and fare','Please reconfirm the latest fare, flight times, availability and ticketing deadline for '+guest+'. Please hold issuance until we confirm.\n\n'+itinerary(flight)],
    'flight-issue':['Please issue flight ticket','Please review the selected itinerary for '+guest+' and issue the ticket once confirmed.\n\n'+itinerary(flight)],
    'inbound-ticket':['E-ticket for joining','Please review your joining itinerary below. We will share the helicopter manifest separately when available.\n\n'+itinerary(flight)],
    manifest:['Helicopter manifest'+(movement?(outbound?' (leaving)':' (joining)'):''),'Please review the helicopter manifest for your crew change.'],
    'outbound-travel':['Sign-off flight and helicopter manifest','Please review your sign-off itinerary and helicopter arrangements.\n\n'+itinerary(flight)],
    costs:['Cost reconciliation','Please verify the service charges and provide the invoices or booking references for this rotation.'],
    close:['Rotation close-out','Please review the final rotation record and flag any remaining follow-up items.']
  };
  const [subject,message]=specific[template] || specific.followup;
  const headers=emailTemplates[template]?.role==='flight'?flightHeaders(mailSettings,rotationDate,rotationId):{to:contact?.email || '',cc:'',subject:`${vessel} / ${subject} / ${on}`};
  return {...headers,
    body:[template==='vessel-brief'?'Dear Captain,':greeting,intro,message,'Best regards,'].join('\n\n')};
}

const enc=new TextEncoder();
const wrap=value=>value.match(/.{1,76}/g)?.join('\r\n') || '';
function base64(bytes) {
  let binary='';
  for (let start=0;start<bytes.length;start+=8192) binary+=String.fromCharCode(...bytes.subarray(start,start+8192));
  return btoa(binary);
}
function subjectHeader(value) {
  const chunks=[];
  let chunk='';
  for (const character of asLine(value)) {
    if (enc.encode(chunk+character).length>42) {chunks.push(chunk);chunk='';}
    chunk+=character;
  }
  if (chunk) chunks.push(chunk);
  return chunks.map(part=>'=?UTF-8?B?'+base64(enc.encode(part))+'?=').join('\r\n ');
}
export async function exportRotationEmail(template,draft,files) {
  const to=mailRecipientAddresses(draft.to || '');
  const bcc=mailRecipientAddresses(draft.bcc||'');
  const cc=mailRecipientAddresses(draft.cc || '');
  if (!to.length) throw Error('ระบุผู้รับในช่อง To ก่อนดาวน์โหลดร่าง');
  if (!draft.subject.trim() || !draft.body.trim()) throw Error('กรอก Subject และข้อความก่อนดาวน์โหลด');
  const required=emailTemplates[template]?.files || (files?.attachment?.size?['attachment']:[]);
  const attachments=[];
  for (const role of required) {
    const file=files[role];
    if (!file?.size) throw Error('แนบ '+labelForFile[role]+' ก่อนดาวน์โหลดร่าง');
    if (file.size>4*1024*1024) throw Error(labelForFile[role]+' ต้องมีขนาดไม่เกิน 4 MB');
    const bytes=new Uint8Array(await file.arrayBuffer());
    const type=role==='manifest' && /\.xlsx$/i.test(file.name) && bytes[0]===80 && bytes[1]===75
      ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' :
      /\.pdf$/i.test(file.name) && new TextDecoder().decode(bytes.slice(0,5))==='%PDF-' ? 'application/pdf' : '';
    if (!type) throw Error('เลือก E-ticket เป็น PDF และ Manifest เป็น PDF หรือ XLSX');
    attachments.push({role,type,bytes});
  }
  // Keep display names with commas in outbound hotel drafts.
  const display=(value,addresses)=>{
    if(!['hotel-sindhorn','hotel-park','hotel-western'].includes(template))return addresses;
    const parts=value.split(';').map(s=>s.trim());
    if(parts.length!==addresses.length)return addresses;
    return addresses.map((address,i)=>{
      const name=parts[i].match(/^([A-Za-z0-9 .,'-]+)\s*<[^<>]+>$/)?.[1].trim();
      return name?'"'+name+'" <'+address+'>':address;
    });
  };
  const headers=['X-Unsent: 1','MIME-Version: 1.0','To: '+display(draft.to,to).join(',\r\n '),...(cc.length?['Cc: '+display(draft.cc,cc).join(',\r\n ')]:[]),
    ...(bcc.length?['Bcc: '+bcc.join(',\r\n ')]:[]),'Subject: '+subjectHeader(draft.subject)];
  let textPart=['Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',wrap(base64(enc.encode(isCrewManifest(template)?draft.body.replace(/\*\*/g,''):draft.body)))];
  if(isCrewManifest(template)||isHotel(template)||/\*\*|__|~~/.test(draft.body)){
    const part='fv-'+crypto.randomUUID();
    textPart=['Content-Type: multipart/alternative; boundary="'+part+'"','','--'+part,...textPart,
      '--'+part,'Content-Type: text/html; charset=UTF-8','Content-Transfer-Encoding: base64','',
      wrap(base64(enc.encode(formattedBody(draft.body)))),'--'+part+'--',''];
  }
  if (!attachments.length) return [...headers,...textPart,''].join('\r\n');
  const boundary='fv-'+crypto.randomUUID();
  return [...headers,`Content-Type: multipart/mixed; boundary="${boundary}"`,'',`--${boundary}`,...textPart,
    ...attachments.flatMap(({role,type,bytes})=>{
      const filename=labelForFile[role].replace(/ /g,'-')+(type==='application/pdf'?'.pdf':'.xlsx');
      return [`--${boundary}`,'Content-Type: '+type,'Content-Transfer-Encoding: base64',
        `Content-Disposition: attachment; filename="${filename}"`,'',wrap(base64(bytes))];
    }),`--${boundary}--`,''].join('\r\n');
}

// Keep rich drafts and long lists out of the URL. Outlook Web opens an editable draft only.
export function outlookWebDraft(template,draft){
  const base='https://outlook.office.com/mail/deeplink/compose';
  const fields={};
  for(const key of ['to','cc','bcc']){
    const addresses=mailRecipientAddresses(draft[key]||'');
    if(addresses.length)fields[key]=addresses.join(';');
  }
  if(/[\r\n]/.test(draft.subject||''))throw Error('กรุณากรอกหัวข้อเพียงบรรทัดเดียว');
  if(draft.subject)fields.subject=draft.subject;
  const query=obj=>new URLSearchParams(obj).toString().replaceAll('+','%20');
  const link=({to,cc,...rest})=>{
    if(!cc)return base+'?'+query({...to&&{to},...rest});
    // Outlook Web can ignore a top-level cc. Use its web protocol handler
    // with an encoded mailto URI, keeping the actual link HTTPS.
    const recipients=(to||'').split(';').map(a=>encodeURIComponent(a).replace(/%40/g,'@')).join(',');
    const mailto='mailto:'+recipients+'?'+query({cc:cc.replaceAll(';',','),...rest});
    return base+'?'+query({mailtouri:mailto});
  };
  const {bcc,...headers}=fields;
  const body=draft.body||'';
  const rich=isHotel(template)||isCrewManifest(template)||/\t|\*\*|__|~~/.test(body);
  const all=link({...headers,body});
  const manualHeaders=link(headers).length>1800;
  const paste=Boolean(body)&&(rich||all.length>1800);
  return {url:manualHeaders?base:paste?link(headers):all,paste,manualHeaders,fields};
}
