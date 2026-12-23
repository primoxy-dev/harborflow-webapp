// Profile data is supplied privately. It is never bundled with the app.
export const hotelLabels={
  kantary:'HO · Kantary Hotel',
  sindhorn:'HI · Sindhorn Midtown Hotel',
  park:'HI · The Park Nine Hotel Suvarnabhumi',
  western:'HI · Best Western Nada Don Mueang Airport Hotel'
};
const spellings={
  kantary:['แคนทารี','แคนทารี่'],
  sindhorn:['สินธร มิดทาวน์'],
  park:['เดอะ พาร์ค ไนน์','พาร์ค 9','park 9'],
  western:['เบสท์ เวสเทิร์น นาดา ดอนเมือง']
};
const compactPlace=s=>s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu,'');

// Match a typed prefix with one substitution, insertion, deletion or adjacent swap.
function nearPrefix(word,q){
  if(q.length<4||word.length<q.length-1)return false;
  let i=0;
  while(i<q.length&&q[i]===word[i])i++;
  return word.startsWith(q.slice(i+1),i)||word.startsWith(q.slice(i),i+1)
    ||word.startsWith(q.slice(i+1),i+1)
    ||(q[i]===word[i+1]&&q[i+1]===word[i]&&word.startsWith(q.slice(i+2),i+2));
}

export function placeSuggestions(places,query){
  const q=compactPlace(query);
  const matches=[];
  for(const name of new Set(places)){
    const full=compactPlace(name);
    if(!q||full.startsWith(q)){matches.push({name,rank:0});continue;}
    if(full.includes(q)){matches.push({name,rank:1});continue;}
    const aliases=spellings[hotelKey(name)]||[];
    if(aliases.some(a=>compactPlace(a).includes(q))){matches.push({name,rank:2});continue;}
    const words=[name,...aliases].join(' ').toLowerCase().split(/[\s-]+/);
    if(words.some(w=>nearPrefix(w,q))||nearPrefix(full,q))matches.push({name,rank:3});
  }
  return matches.sort((a,b)=>a.rank-b.rank).map(m=>m.name);
}
export function hotelKey(vendor=''){
  if(/kantary/i.test(vendor))return 'kantary';
  if(/park\s*(nine|9)/i.test(vendor))return 'park';
  if(/best western|nada/i.test(vendor))return 'western';
  if(/สินธร|sindhorn/i.test(vendor))return 'sindhorn';
  return '';
}
export const isHotel=template=>template==='hotel'||template?.startsWith('hotel-');
const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
function dateLabel(value,table=false){
  const parts=/^(\d{4})-(\d\d)-(\d\d)$/.exec(value||'');
  if(!parts)return value||'[date]';
  const [,year,month,day]=parts;
  return table?[day,months[+month-1],year.slice(-2)].join('-'):day+' '+months[+month-1];
}
const clock=(time,period)=>time?time.replace(':','')+' hrs.':period;
const joinAddresses=(...values)=>[...new Set(values.filter(Boolean).flatMap(v=>v.split(';')).map(v=>v.trim()).filter(Boolean))].join('; ');
export function kantaryMonths(schedule,rotationDate,today,requested){
  const current=rotationDate.slice(0,7);
  const months=new Set([current,...(schedule?.months||[]),...Object.keys(schedule?.archivedMonths||{})]);
  const weekAhead=new Date(Date.parse(today)+7*86400000).toISOString().slice(0,7);
  const suggested=today.startsWith(current)&&months.has(weekAhead)?weekAhead:current;
  const selected=months.has(requested)?requested:suggested;
  const format=new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'});
  const options=Object.fromEntries([...months].sort().map(m=>[m,format.format(new Date(m+'-01'))]));
  return {selected,options};
}

export function kantaryRows(state,month,phones={},previous=''){
  const notes=new Map();
  for(const line of previous.split(/\r?\n/)){
    const cells=line.split('\t');
    if(cells.length!==9||!/^\d+$/.test(cells[0]))continue;
    const key=JSON.stringify([cells[1],cells[7]]);
    notes.set(key,notes.has(key)?'':cells[8]);
  }
  const rows=[['No.','Name','Telephone','Company Name','Check-in','Check-out','Total night','Offshore Trip','Remark']];
  const schedule=state.schedule?.archivedMonths?.[month]||state.schedule;
  const people=new Map(state.people.map(p=>[p.id,p]));
  const days=state.rotations.filter(r=>r.date.startsWith(month+'-')).sort((a,b)=>a.date.localeCompare(b.date));
  for(const r of days){
    const active=new Map(state.movements.filter(m=>m.active&&m.rotationId===r.id&&m.direction===state.policy.hoDirection).map(m=>[m.personId,m]));
    for(const row of schedule?.people||[]){
      if(row.entries?.[r.date]!=='HO')continue;
      const p=people.get(row.personId),m=active.get(row.personId);
      if(!m||p?.classification!=='Crew'||m.exceptions?.skipServices?.includes('Hotel'))continue;
      const stays=state.bookings.filter(b=>b.rotationId===r.id&&b.type==='Hotel'&&b.status!=='Cancelled'&&(b.movementId===m.id||b.members?.includes(m.id)));
      const stay=stays.find(b=>hotelKey(b.vendor)==='kantary')||stays.find(b=>!b.vendor);
      if(stays.length&&!stay)continue;
      const start=stay?.details?.checkIn||new Date(Date.parse(r.date)-86400000).toISOString().slice(0,10);
      const end=stay?.details?.checkOut||r.date;
      const company=row.company||p.company||'';
      const name=row.name||p.name;
      const remark=notes.get(JSON.stringify([name,dateLabel(r.date,true)]))??(/^early check[ -]?in$/i.test(stay?.remarks?.trim())?stay.remarks.trim():'');
      rows.push([rows.length,name,p.phone||phones[p.id]||'',/^intl['’]?\s*sos$/i.test(company)?'ISOS':company,
        start,end,(Date.parse(end)-Date.parse(start))/86400000,r.date,remark]);
    }
  }
  return rows;
}

export function hotelDraft({booking,guest,monthly,month,contact,policy,cc='',profiles={},key,flight,transfer}){
  const b=booking||{},d=b.details||{};
  key=key||(monthly?'kantary':hotelKey(b.vendor));
  const profile=profiles[key]||{},bill=profiles.billing||{};
  const to=profile.to||contact?.email||'';
  const name=[guest?.title,guest?.name].filter(Boolean).join(' ')||'[Guest name]';
  const park=key==='park',western=key==='western',sindhorn=key==='sindhorn';
  if(key==='kantary'){
    const period=month==='[Month YYYY]'?month:new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01'));
    const rows=(monthly||[]).map((row,i)=>row.map((v,j)=>{
      if(i&&[4,5,7].includes(j))return dateLabel(v,true);
      if(i&&j===3&&/^FVSB$/i.test(v))return profile.payer||'FPSO VENTURES SDN BHD';
      return String(v??'').replace(/[\r\n\t]/g,' ');
    }).join('\t')).join('\n');
    return {to,cc:joinAddresses(profile.cc,cc),subject:'SUKSAN SALAMANDER : Rooms Booking at Kantary Hotel for FPSO Ventures crew - '+period,
      body:['Dear Khun '+(profile.coordinator||'Natthanee')+',',
        'Kindly book the rooms at Kantary hotel for FPSO Ventures crew who will be onboard the vessel in '+period+' as per the below details.',
        rows||'[Rooming list]',
        'The meal allowance max '+(profile.meal||'THB 1,000.-')+' will be required for each => charge to '+(profile.payer||'FPSO VENTURES SDN BHD')+'.'].join('\n\n')};
  }
  const normalized=value=>String(value||'').replace(/^(?:mr|ms|mrs)\.?\s+/i,'').trim().replace(/\s+/g,' ').toLowerCase();
  const special=(park||sindhorn||western)&&profile.guests?.find(g=>g.names.some(n=>normalized(n)===normalized(guest?.name)));
  const purpose=d.purpose||(sindhorn?'visa & work permit':'');
  const hotel=park?'The Park Nine Hotel Suvarnabhumi':western?'Best Western Nada Don Mueang Airport Hotel, Bangkok':sindhorn?'Sindhorn Midtown Hotel':b.vendor||'[Hotel]';
  const arrival=dateLabel(d.checkIn),departure=dateLabel(d.checkOut);
  const start=d.checkIn&&d.checkOut&&d.checkIn.slice(0,7)===d.checkOut.slice(0,7)?arrival.slice(0,2):arrival;
  const period=start+' - '+departure+(/^\d{4}-/.test(d.checkOut)?"'"+d.checkOut.slice(2,4):'');
  const subject=park?'Gulf Agency Company (Thailand) Ltd. / Room booking at The Park Nine Hotel':
    western?"Room booking at Best Western hotel for FVSB's crews on "+period:
    'Booking '+hotel+' : FSO Suksan Salamander - '+(special?.subjectName||name)+(purpose?' ('+purpose+')':'');
  const flightNumber=d.departureFlight||flight?.details?.flightNo||'[flight no.]';
  const flightTime=clock(d.departureTime||flight?.time,'[flight time]');
  const shuttle=clock(d.shuttleTime||transfer?.time||(park&&(d.dayUse||d.checkIn===d.checkOut)?d.outTime:''),'[shuttle time]');
  const meridiem=(time,fallback)=>time?(Number(time.slice(0,2))<12?'am':'pm'):fallback;
  const stay='Check in   : '+arrival+'/'+(sindhorn?meridiem(d.inTime,'pm')+' – arrival flight to be advised':western?meridiem(d.inTime,'pm'):clock(d.inTime,park?'[check-in time]':'pm'))+
    '\nCheck out  : '+departure+'/'+(sindhorn||western?meridiem(d.outTime,'am'):clock(d.outTime,park?'[check-out time]':'am'))+(western?' - Departure flight : '+flightNumber+' @ '+flightTime:park?' – departure flight : '+flightNumber+'@'+flightTime:'');
  const request=park?'Please reserve one seat of shuttle bus from hotel to Suvarnabhumi airport on '+departure+' at '+shuttle:
    western?'**Requirement : kindly arrange Box Breakfast and please book a seat of hotel shuttle from hotel to Don Mueang airport on '+departure+' at '+shuttle:
    sindhorn?'**Please do not collect any deposit for our booking**\n\nBooker : '+(profile.booker||'[IHG reference]'):'';
  const limit=policy?.limit??(western?100000:null);
  const meal=d.meal||((park||sindhorn)&&(special||limit==null)?'UNLIMITED amount':limit!=null?'at max THB '+(limit/100).toLocaleString('en-US')+'.- /Day/Pax only':policy&&guest?.nationality?'UNLIMITED amount':'[meal policy]');
  const charge='Company will be responsible for room '+(western?'with ABF and food & beverage ':park?'without breakfast, and food & non-alcohol drink ':'with breakfast and food & non-alcohol drink ')+meal+'.\n'+
    "Any alcohol drink, "+(park?"":"laundry, ")+"telephone & mini bar are for guest's account.";
  const invoice=[bill.company||'[Company]',bill.address||'[Billing address]',(park?'Tax ID:   ':'TAX ID:  ')+(bill.tax||'[Tax ID]')].join('\n');
  const body=[western?'Dear Reservation,':'Dear reservation,',
    'Kindly arrange 1 '+(d.room||((park||western)?'single superior':'single'))+' room'+(western?' with ABF':'')+' at '+hotel+' as per the following details.',
    (western?'Guest name :  ':'Guest Name : ')+(special?.roomName||name),stay,request,charge,'PLEASE ISSUE INVOICE TO:',
    park?'Billing address to be shown in the invoice':'',invoice,park?'Delivery address':'Billing delivery address:',bill.delivery||'[Delivery address and PIC]',
    sindhorn?'The invoice settlement will be made by us as same as today.':'The invoice settlement will be made by us as usual.',
    sindhorn?'Your kind confirmation is highly appreciated.':'Appreciate your kind confirmation.'].filter(Boolean).join('\n\n');
  if(sindhorn||park){
    const email=guest?.email?.trim()||special?.email;
    const label=special?.display||guest?.name;
    const recipient=email&&label?label+' <'+email+'>':email;
    return {to,cc:park?joinAddresses(profile.cc,recipient):joinAddresses(recipient,profile.cc),subject,body};
  }
  const shared=(profile.cc||'').split(';').map(x=>x.trim()).filter(Boolean);
  if(western){
    const email=guest?.email?.trim()||special?.email;
    const recipient=email&&special?.display?special.display+' <'+email+'>':email;
    return {to,cc:joinAddresses(...shared.slice(0,-1),recipient,shared.at(-1)),subject,body};
  }
  return {to,cc:joinAddresses(...shared,guest?.email,cc),subject,body};
}

const safe=v=>v.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function roomingTable(p){
  return '<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;font:12px Calibri,Arial;color:#111">'+p.split('\n').map((line,i)=>'<tr>'+line.split('\t').map((v,j)=>{
    const color=j===7?'#c00000':j<4?'#2e75b6':'#305496';
    return '<td style="border:1px solid #454545;padding:2px 7px;white-space:nowrap;text-align:'+
      (i&&[1,3,8].includes(j)?'left':'center')+';'+(i?'':'font-weight:bold;color:#fff;background:'+color)+'">'+safe(v)+'</td>';
  }).join('')+'</tr>').join('')+'</table>';
}
export function formattedBody(text){
  const western=text.includes('Best Western Nada'),park=text.includes('The Park Nine'),sindhorn=text.includes('Sindhorn Midtown');
  const family=western?'Courier New,monospace':'Calibri,Arial,sans-serif';
  const html=text.replaceAll('\r\n','\n').split(/\n\n/).map(p=>{
    if(p.startsWith('No.\t'))return roomingTable(p);
    const deposit=p.startsWith('**Please do not collect');
    let value=deposit?safe(p):safe(p).replace(/\*\*(.+?)\*\*/g,'<b>$1</b>').replace(/__(.+?)__/g,'<i>$1</i>').replace(/~~(.+?)~~/g,'<u>$1</u>');
    value=value.replaceAll('\n','<br>').replace('UNLIMITED','<b>UNLIMITED</b>');
    if(/^The meal allowance/.test(p))value=value.replace(/(=&gt; charge to .+?)([.])?$/,'<b>$1</b>$2');
    const request=/^(Please reserve|Please arrange Box|\*\*Requirement)/.test(p);
    const highlight=request||/^(The meal allowance|Meal allowance|Billing delivery|Billing address to be shown|Delivery address)/.test(p)||(park&&p.startsWith('The invoice settlement'));
    const red=request||p.startsWith('Booker :')||(sindhorn&&p.startsWith('The invoice settlement'));
    const bold=deposit||(western&&(/^(Guest name|Check in|\*\*Requirement)/.test(p)||p.includes('\nTAX ID:')))||(!western&&/^(Guest Name|Check in|Please reserve|Billing address to be shown|Delivery address)/.test(p))||(sindhorn&&p.includes('\nTAX ID:'));
    return '<p style="margin:0 0 17px;'+(p.startsWith('The meal allowance')?'margin-top:44px;':'')+'"><span style="'+(red?'color:#ff0000;':'')+(highlight?'background-color:#ffff00;':'')+(bold?'font-weight:bold;':'')+'">'+value+'</span></p>';
  }).join('');
  return '<html><body><div style="font:14px/1.32 '+family+';color:#252525">'+html+'</div></body></html>';
}
