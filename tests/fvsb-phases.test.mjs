import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {applyFvsb,emptyFvsb} from '../lib/fvsb-model.mjs';
import {plannerNumbers,ordinal,rosterDiff,plannerUploadDue} from '../lib/fvsb-planning.mjs';
const ctx={actor:'ops',now:'2026-12-31T17:01:00Z',id:randomUUID,enforceReview:true};
const run=(s,action,input)=>applyFvsb(s,{action,input},ctx).state;
const day='2027-01-05',later='2027-01-08';
const row=(name,entries={[day]:'HO'})=>({name,entries,company:'Fixture',position:'Deck'});
const file={source:'Fixture.xlsx',revision:'2027-01-04',mode:'partial',confirmed:true,months:['2027-01'],from:'2027-01-01',to:'2027-01-31',people:[row('Demo A'),row('Demo B')]};
const start=()=>run(emptyFvsb(),'import',file);
test('Excel reminder follows Monday and Thursday in Bangkok and clears on committed import',()=>{
  const week=Array.from({length:7},(_,i)=>plannerUploadDue([], '2026-12-'+(14+i)));
  assert.deepEqual(week,[true,false,false,true,false,false,false]);
  const thu='2026-12-17';
  assert.equal(plannerUploadDue([{at:'2026-12-16T16:59:59Z'}],thu),true);
  const {state}=applyFvsb(emptyFvsb(),{action:'import',input:file},{...ctx,now:'2026-12-16T17:00:00Z'});
  assert.equal(plannerUploadDue(state.revisions,thu),false);
  assert.equal(plannerUploadDue(state.revisions,'2026-12-21'),true);
});
test('planner compares cells by identity and day, including cleared and numeric days',()=>{
  const s=start(),[a,b]=s.people;
  assert.deepEqual(s.schedule.changes,{});
  const next=run(s,'import',{...file,people:[row('Demo B'),row('Demo A',{[day]:null,[later]:'HI','2027-01-09':3})]});
  assert.deepEqual(next.schedule.changes,{'2027-01':{[a.id]:{[day]:'HO',[later]:null,'2027-01-09':null}}});
  const range=run(next,'import',{...file,from:'2027-01-09',people:[row('Demo A',{'2027-01-09':4})]});
  assert.deepEqual(range.schedule.changes['2027-01'][a.id],{[day]:'HO',[later]:null,'2027-01-09':3});
  const same=run(range,'import',{...file,people:[row('Demo A',{'2027-01-09':4})]});
  assert.deepEqual(same.schedule.changes,{});
  const full=run(same,'import',{...file,mode:'full',people:[row('Demo A')]});
  assert.equal(full.schedule.changes['2027-01'][b.id][day],'HO');
});
test('planner keeps archived highlights and compares a returning month against its archive',()=>{
  const s=start(),id=s.people[0].id;
  const changed=run(s,'import',{...file,people:[row('Demo A',{[day]:'HI'})]});
  const feb=run(changed,'import',{...file,months:['2027-02'],from:'2027-02-01',to:'2027-02-28',people:[row('Demo A',{'2027-02-01':4})]});
  assert.deepEqual(feb.schedule.changes,{});
  assert.equal(feb.schedule.archivedMonths['2027-01'].changes['2027-01'][id][day],'HO');
  const back=run(feb,'import',file);
  assert.equal(back.schedule.changes['2027-01'][id][day],'HI');
});
test('preview confirmation, stable crew aliases, reimport and full withdrawal',()=>{
  assert.throws(()=>run(emptyFvsb(),'import',{...file,confirmed:false}),/Confirm/);
  const s=start();
  const task=s.tasks.find(t=>t.movementId);
  task.status='Completed';task.completion=ctx.now;
  const next=run(s,'import',{...file,people:[{...row('Alternate'),crewId:s.people[0].id}]});
  assert.equal(next.tasks.find(t=>t.id===task.id).completion,ctx.now);
  assert.equal(next.people.length,2);
  const final=run(next,'import',{...file,mode:'full',people:[row('Alternate',{[later]:'HO'})]});
  assert.equal(final.people.length,2);
  assert.equal(rosterDiff(next,final).removed.length,2);
  assert.equal(final.movements.filter(m=>m.active).length,1);
  assert.equal(final.tasks.filter(t=>t.key.startsWith('review:')).length,12);
});
test('execute only cleared passengers and preserve manifest history when rescheduled',()=>{
  let s=start();
  const r=s.rotations[0],rotationId=r.id,[a,b]=s.movements;
  r.phase='Services';
  s=run(s,'heli',{rotationId,code:'H1',checkIn:'08:00',departure:'09:00',arrival:'10:00',passengers:[a.id]});
  const flight={rotationId,id:s.rotations[0].flights[0].id};
  assert.throws(()=>run(s,'fly',flight),/Mandatory/);
  s.tasks=s.tasks.filter(t=>t.movementId===b.id||!t.preparation);
  s=run(s,'fly',flight);
  assert.equal(s.rotations[0].partial,true);
  assert.throws(()=>run(s,'outcome',{rotationId,movementId:a.id,outcome:'Standby'}));
  s=run(s,'outcome',{rotationId,movementId:b.id,outcome:'Rescheduled',date:later});
  assert.equal(s.rotations[0].phase,'Executed');
  assert.equal(s.movements.at(-1).previous,b.id);
  assert.equal(s.tasks.filter(t=>t.key.startsWith('move:')).length,6);
});
test('group request, Bangkok year, approval, amount and passenger references',()=>{
  let s=start();
  const [a,b]=s.movements;
  const input={rotationId:a.rotationId,movementId:a.id,members:[b.id],type:'Flight',status:'Requested',date:'2026-12-31',cost:101,
    travellers:[{movementId:b.id,pnr:'TEST'}]};
  s=run(s,'limits',{type:'Flight',currency:'THB',amount:100});
  s=run(s,'booking',input);
  const book=s.bookings[0];
  assert.equal(book.number,'FVSB-2027-0001');
  assert.deepEqual(book.shares.map(x=>x.amount),[51,50]);
  assert.equal(book.travellers[1].pnr,'TEST');
  const confirm={...input,id:book.id,status:'Confirmed'};
  assert.throws(()=>run(s,'booking',confirm),/approval/);
  s=run(s,'approve',{id:book.id});
  s=run(s,'booking',confirm);
  assert.throws(()=>run(s,'booking',{...confirm,cost:120}),/approval/);
  assert.throws(()=>run(s,'booking',{...confirm,split:'Custom',custom:[10,10]}),/allocations/);
});
test('day use, capacity and medical renewal thresholds',()=>{
  let s=start();
  const [a,b]=s.movements;
  const base={rotationId:a.rotationId,movementId:a.id,members:[b.id],date:day,status:'Planned'};
  assert.throws(()=>run(s,'booking',{...base,type:'Transportation',details:{seats:1}}),/seats/);
  const details={dayUse:true,checkIn:day,checkOut:day,inTime:'13:00',outTime:'20:00'};
  s=run(s,'booking',{...base,type:'Hotel',details});
  assert.throws(()=>run(s,'booking',{...base,type:'Hotel',details:{...details,outTime:'11:00'}}),/day use/);
  s=run(s,'document',{kind:'Medical',personId:a.personId,label:'Fixture',expiry:'2027-04-01'});
  assert.deepEqual(s.tasks.filter(t=>t.key.startsWith('expiry:')).map(t=>t.due),['2027-01-01','2027-01-31','2027-03-02']);
});
test('manual sent record freezes annual ordinal and flags schedule changes',()=>{
  let s=start();
  const r=s.rotations[0];
  const draft={rotationId:r.id,step:0,template:'crew-list',to:'test@example.com',subject:'Sample',body:'Demo'};
  s=run(s,'email-draft',draft);
  assert.equal(s.rotations[0].publishedNumber,undefined);
  s=run(s,'email-draft',{...draft,sent:true});
  s=run(s,'import',{...file,people:[row('Demo A',{'2027-01-02':'HI'})]});
  const seq=plannerNumbers(s).get(r.id);
  assert.equal(seq.conflict,true);
  assert.equal(ordinal(seq.number),'1st');
  assert.equal(ordinal(112),'112th');
});
test('zero cost requires review, reopen reason and fresh review',()=>{
  let s=start();
  const r=s.rotations[0],rotationId=r.id;
  r.phase='Reconciliation';
  const close={rotationId,phase:'Closed'};
  assert.throws(()=>run(s,'phase',close),/review/);
  s=run(s,'review',{rotationId,zero:true});
  s=run(s,'phase',close);
  assert.throws(()=>run(s,'reopen',{rotationId}),/Reason/);
  s=run(s,'reopen',{rotationId,reason:'Fixture correction'});
  assert.equal(s.rotations[0].phase,'Reconciliation');
  assert.throws(()=>run(s,'phase',close),/review/);
});

import {hotelDraft,formattedBody} from '../lib/fvsb-hotel.mjs';
import {exportRotationEmail} from '../lib/fvsb-mail.mjs';
test('monthly rooming table escapes guest content, hotel-specific instructions and draft export',async()=>{
  const draft=hotelDraft({month:'2027-01',monthly:[['No.','Guest'],[1,'<Guest>']],contact:{email:'hotel@example.org'}});
  assert.match(draft.subject,/January 2027/);
  assert.match(formattedBody(draft.body),/<table/);
  assert.match(formattedBody(draft.body),/&lt;Guest&gt;/);
  const email=await exportRotationEmail('hotel',draft,{});
  assert.match(email,/X-Unsent: 1/);
  assert.match(email,/text\/html/);
  for(const [vendor,pattern] of [['Park 9',/Suvarnabhumi/],['Best Western DMK',/Box Breakfast/],['Sindhorn',/deposit/]]){
    assert.match(hotelDraft({booking:{vendor,details:{checkIn:day,checkOut:later}}}).body,pattern);
  }
});
test('two hotel bookings keep separate drafts and export never marks sent',async()=>{
  let s=start();
  const {rotationId,id:movementId}=s.movements[0];
  for(const vendor of ['Hotel A','Hotel B']){
    s=run(s,'booking',{rotationId,movementId,vendor,date:day,type:'Hotel',status:'Planned'});
    s=run(s,'email-draft',{step:4,template:'hotel',rotationId,movementId,bookingId:s.bookings.at(-1).id,
      to:'fixture@example.org',subject:vendor,body:'Demo'});
  }
  assert.equal(s.emailDrafts.length,2);
  await exportRotationEmail('hotel',s.emailDrafts[0],{});
  assert.equal(s.emailDrafts[0].mailStatus,'Draft');
  assert.equal(s.rotations[0].publishedNumber,undefined);
});
test('cancel withdrawn service without erasing its original cost or reference',()=>{
  let s=start();
  const b={rotationId:s.rotations[0].id,movementId:s.movements[0].id,date:day,type:'Hotel',status:'Confirmed',cost:170000,reference:'old'};
  s=run(s,'booking',b);
  s=run(s,'import',{...file,mode:'full',people:[row('Demo B')]});
  s=run(s,'booking',{...b,id:s.bookings[0].id,status:'Cancelled',cost:0});
  assert.equal(s.bookings[0].cost,170000);
  assert.equal(s.bookings[0].changes[0].previous.reference,'old');
});

test('private templates stay separate from saved drafts and validate address headers',()=>{
  let s=start();
  const input={rotationId:s.rotations[0].id,step:0,template:'crew-list',subject:'Example',body:'Demo',bcc:'blind@example.org'};
  s=run(s,'mail-template',input);
  assert.equal(s.mailTemplates[0].actor,ctx.actor);
  assert.equal(s.emailDrafts?.length||0,0);
  s=run(s,'email-draft',{...input,subject:'Revised'});
  assert.equal(s.emailDrafts[0].bcc,input.bcc);
  assert.equal(s.mailTemplates[0].subject,'Example');
  assert.throws(()=>run(s,'email-draft',{...input,bcc:'x@example.org\r\nTo: y@example.org'}));
});
test('formatting, hidden copy and optional PDF export keep HTML escaped',async()=>{
  const file=new Blob(['%PDF-sample']);
  file.name='sample.pdf';
  const email=await exportRotationEmail('crew-list',{to:'a@example.org',bcc:'b@example.org',subject:'Sample',body:'**hello** <script>'},{attachment:file});
  assert.match(email,/Bcc: b@example.org/);
  assert.match(email,/Content-Type: text\/html/);
  assert.match(email,/Content-Type: application\/pdf/);
  assert.match(formattedBody('**hello** <script>'),/<b>hello<\/b> &lt;script&gt;/);
});

test('Kantary HO uses offshore month and converts adjacent-month check-in to short format',()=>{
  const d=hotelDraft({key:'kantary',month:'2026-12',monthly:[['No.','Name','Telephone','Company Name','Check-in','Check-out','Total night','Offshore Trip','Remark'],[1,'Demo','','FVSB','2026-11-30','2026-12-01',1,'2026-12-01','']],profiles:{kantary:{payer:'Fixture Co',meal:'THB 1,000.-'}}});
  assert.match(d.subject,/December 2026/);
  assert.match(d.body,/30-Nov-26\t01-Dec-26/);
  assert.match(formattedBody(d.body),/#c00000/);
  assert.match(formattedBody(d.body),/charge to Fixture Co/);
});
test('outbound hotel recipients and room instructions use the selected movement',async()=>{
  const profiles={western:{to:'hotel@example.org',cc:'desk@example.org; office@example.org'},billing:{company:'Demo',tax:'123',delivery:'Example'}};
  const d=hotelDraft({key:'western',profiles,guest:{name:'Guest',email:'crew@example.org'},policy:{limit:100000},booking:{details:{checkIn:'2026-12-15',checkOut:'2026-12-16',shuttleTime:'05:00',departureFlight:'FD3148',departureTime:'07:25'}}});
  assert.equal(d.cc,'desk@example.org; crew@example.org; office@example.org');
  assert.match(d.subject,/15 - 16 Dec'26/);
  assert.match(d.body,/FD3148 @ 0725 hrs/);
  assert.match(d.body,/0500 hrs/);
  assert.match(d.body,/1,000/);
  assert.match(formattedBody(d.body),/color:#ff0000;background-color:#ffff00/);
  assert.match(await exportRotationEmail('hotel-western',d,{}),/multipart\/alternative/);
});

import {kantaryRows} from '../lib/fvsb-hotel.mjs';
test('Kantary table uses only current HO crew, retains matched notes and skips other hotels',()=>{
 const date='2026-12-01';
 const people=['Join','Leave','Other','Visitor','Withdrawn','Manual'].map((name,id)=>({id,name,classification:id===3?'Visitor':'Crew'}));
 const s={policy:{hoDirection:'Inbound'},people,rotations:[{id:'r',date}],
   schedule:{people:people.slice(0,5).map(p=>({personId:p.id,company:'FVSB',entries:{[date]:p.id===1?'HI':'HO'}}))},
   movements:people.map(p=>({id:p.id,rotationId:'r',personId:p.id,active:p.id!==4,direction:'Inbound'})),
   bookings:[{type:'Hotel',rotationId:'r',movementId:2,vendor:'Other hotel'}]};
 const rows=kantaryRows(s,'2026-12',{0:'000-000'},'1\tJoin\t\tFVSB\t30-Nov-26\t01-Dec-26\t1\t01-Dec-26\tearly check in');
 assert.equal(rows.length,2);
 assert.deepEqual(rows[1],[1,'Join','000-000','FVSB','2026-11-30',date,1,date,'early check in']);
 const d=hotelDraft({key:'kantary',month:'2026-12',monthly:rows});
 assert.match(d.body,/Dear Khun Natthanee,/);
 assert.match(d.body,/THB 1,000\.- will be required for each => charge to FPSO VENTURES SDN BHD\./);
 assert.match(formattedBody(d.body),/<b>=&gt; charge to FPSO VENTURES SDN BHD<\/b>/);
 s.schedule.people[0].entries[date]='HI';
 assert.equal(kantaryRows(s,'2026-12').length,1);
});

import {plannerWindow} from '../lib/fvsb-planning.mjs';
test('rolling planner joins archives, changes and new members across New Year',()=>{
 const workbook={months:['2027-01'],archivedMonths:{'2026-12':{people:[{personId:'a',entries:{'2026-12-31':'HO','2027-01-01':'HO'}}],changes:{'2026-12':{a:{'2026-12-31':2}}}}},
 people:[{personId:'a',entries:{'2027-01-01':'HI'}},{personId:'b',entries:{'2027-01-01':'HO'}}],changes:{'2027-01':{a:{'2027-01-01':null}}}};
 const v=plannerWindow(workbook,'2026-12','2026-12-31');
 assert.equal(v.range.length,20);
 assert.equal(v.range.at(-1),'2027-01-19');
 assert.deepEqual(v.people.map(p=>p.entries),[{'2026-12-31':'HO','2027-01-01':'HI'},{'2027-01-01':'HO'}]);
 assert.deepEqual(v.changes.a,{'2026-12-31':2,'2027-01-01':null});
 assert.equal(plannerWindow(workbook,'2026-12','2026-12-31',true).range[0],'2026-12-01');
 assert.equal(plannerWindow(workbook,'2028-02','2026-12-31').range.length,29);
});

test('Sindhorn builds per-guest headers, stay, billing and formatting independently of other hotels',()=>{
 const profiles={sindhorn:{to:'Desk <desk@example.org>; Sales, Guest <sales@example.org>',cc:'Admin <admin@example.org>; Team, Hotel <hotel@example.org>',booker:'IHG #DEMO',
 guests:[{names:['Alex Demo','Demo Alex'],subjectName:'Mr. Alex Demo',roomName:'Mr. Demo Alex',display:'alex demo',email:'alex@example.org'}]},
 billing:{company:'Demo Corp',tax:'TEST',address:'Demo Street',delivery:'Demo City'}};
 const compose=guest=>hotelDraft({key:'sindhorn',profiles,guest,booking:{details:{checkIn:'2027-01-03',checkOut:'2027-01-04',inTime:'14:00',outTime:'08:30'}}});
 const d=compose({name:'Demo Alex'});
 assert.equal(d.to,profiles.sindhorn.to);
 assert.equal(d.cc,'alex demo <alex@example.org>; '+profiles.sindhorn.cc);
 assert.equal(d.subject,'Booking Sindhorn Midtown Hotel : FSO Suksan Salamander - Mr. Alex Demo (visa & work permit)');
 assert.match(d.body,/Guest Name : Mr\. Demo Alex/);
 assert.match(d.body,/03 Jan\/pm – arrival flight to be advised\nCheck out  : 04 Jan\/am/);
 const html=formattedBody(d.body);
 for(const part of ['<b>UNLIMITED</b>','**Please do not collect any deposit for our booking**','IHG #DEMO','background-color:#ffff00','color:#ff0000','TAX ID:  TEST'])assert.ok(html.includes(part));
 const next=compose({name:'Other Guest',email:'other@example.org'});
 assert.equal(next.cc,'Other Guest <other@example.org>; '+profiles.sindhorn.cc);
 assert.doesNotMatch(JSON.stringify(next),/alex/i);
});

test('Park Nine HI uses hotel contacts first, day-use shuttle, flight and independent billing text',async()=>{
 const {exportRotationEmail}=await import('../lib/fvsb-mail.mjs');
 const profiles={park:{to:'desk@example.org',cc:'sales@example.org; admin@example.org; manager@example.org; Team <team@example.org>',
   guests:[{names:['Demo Alex','Alex Demo'],roomName:'Mr. Alex Demo',display:"'alex demo'",email:'alex@example.org'}]},
   billing:{company:'Demo HQ',tax:'DEMO',address:'Suite 1,\nDemo Road',delivery:'Demo office'}};
 const args={key:'park',profiles,guest:{name:'Demo Alex'},booking:{details:{checkIn:'2026-12-22',checkOut:'2026-12-22',inTime:'13:00',outTime:'20:00',dayUse:true}},
   flight:{details:{flightNo:'XX733'},time:'23:40'}};
 const d=hotelDraft(args);
 assert.equal(d.to,profiles.park.to);
 assert.equal(d.cc,profiles.park.cc+"; 'alex demo' <alex@example.org>");
 assert.equal(d.subject,'Gulf Agency Company (Thailand) Ltd. / Room booking at The Park Nine Hotel');
 assert.match(d.body,/Guest Name : Mr. Alex Demo/);
 assert.match(d.body,/22 Dec\/1300 hrs\.\nCheck out  : 22 Dec\/2000 hrs\. – departure flight : XX733@2340 hrs\./);
 assert.match(d.body,/Suvarnabhumi airport on 22 Dec at 2000 hrs\./);
 assert.doesNotMatch(d.body,/laundry|\[/);
 const html=formattedBody(d.body);
 assert.equal(html.match(/background-color:#ffff00/g).length,4);
 assert.match(html,/color:#ff0000;background-color:#ffff00;font-weight:bold;">Please reserve/);
 assert.match(html,/<b>UNLIMITED<\/b>/);
 assert.match(await exportRotationEmail('hotel-park',d,{}),/Team" <team@example.org>/);
 const second=hotelDraft({...args,guest:{name:'Another Guest',email:'other@example.org'},transfer:{time:'19:30'}});
 assert.match(second.body,/airport on 22 Dec at 1930 hrs/);
 assert.doesNotMatch(JSON.stringify(second),/alex/i);
});

test('Western HI uses the selected guest before admin and includes timed breakfast transfer',()=>{
  const profiles={western:{to:'desk@example.org',cc:'manager@example.org; admin@example.org',guests:[{names:['Example Guest'],display:'Alias',email:'first@example.org',roomName:'Mr. Example Guest'}]}};
  const draft=guest=>hotelDraft({key:'western',profiles,guest,booking:{details:{checkIn:'2026-12-15',checkOut:'2026-12-16',inTime:'14:00',outTime:'05:00'}},flight:{details:{flightNo:'FD3148'},time:'07:25'},transfer:{time:'05:00'}});
  const d=draft({name:'Example Guest'});
  assert.equal(d.cc,'manager@example.org; Alias <first@example.org>; admin@example.org');
  assert.equal(d.subject,"Room booking at Best Western hotel for FVSB's crews on 15 - 16 Dec'26");
  assert.ok(d.body.includes('15 Dec/pm')&&d.body.includes('16 Dec/am - Departure flight : FD3148 @ 0725 hrs.'));
  assert.ok(d.body.includes('on 16 Dec at 0500 hrs.')&&d.body.includes('THB 1,000.- /Day/Pax only'));
  assert.ok(formattedBody(d.body).includes('font-weight:bold;">**Requirement'));
  assert.equal(draft({name:'Second Guest',email:'next@example.org'}).cc,'manager@example.org; next@example.org; admin@example.org');
});

test('today anchor keeps the first of the month reachable and a full month ahead',()=>{
 const book={months:['2026-12','2027-01'],people:[{personId:'a',entries:{'2026-12-01':'HO','2027-01-01':'HI'}}]};
 const v=plannerWindow(book,'2026-12','2026-12-31',true,true);
 assert.equal(v.range[0],'2026-12-01');
 assert.equal(v.range.at(-1),'2027-01-30');
 assert.deepEqual(v.people[0].entries,book.people[0].entries);
 assert.equal(plannerWindow(book,'2026-12','2027-01-15',true,true).range.length,31);
});
