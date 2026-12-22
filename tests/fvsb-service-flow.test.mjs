import test from 'node:test';
import {flightWindow} from '../lib/fvsb-service-flow.mjs';
test('user-selected HO days and two days starting at HI include both Bangkok airports across year boundaries',()=>{
 assert.deepEqual(flightWindow('2027-01-01','HO',{}).days,[]);
 const ho=flightWindow('2027-01-01','HO',{origin:'UTH',destination:'DMK'},['2026-12-31','2026-12-29','2026-12-31']);
 assert.deepEqual(ho.days,['2026-12-29','2026-12-31']);
 assert.ok(!ho.matches({date:'2026-12-28',line:'FD123 UTH DMK 1200 1300'}));
 for(const hub of ['BKK','DMK'])assert.ok(ho.matches({date:ho.days[0],line:'FD123 UTH '+hub+' 1200 1300'}));
 assert.ok(!ho.matches({date:'2027-01-01',line:'FD123 UTH DMK 1200 1300'}));
 const hi=flightWindow('2027-01-01','HI',{origin:'BKK',destination:'UTH'});
 assert.deepEqual(hi.days,['2027-01-01','2027-01-02']);
 assert.ok(hi.matches({date:hi.days[1],line:'FD123 DMK UTH 1200 1300'}));
 assert.ok(!hi.matches({date:hi.days[1],line:'FD123 BKK KKC 1200 1300'}));
});
import assert from 'node:assert/strict';
import {parseFlightLine,checkProgress,individualServices,routeText,passengerTicket,transportDefaults} from '../lib/fvsb-service-flow.mjs';
test('HI transfers leave U-Tapao with a required choice of destination',()=>{
 const hotel={type:'Hotel',vendor:'Park Nine'};
 const hi=skip=>transportDefaults([hotel,{type:'Hotel',vendor:'Old',status:'Cancelled'}],'2027-01-05',skip,'HI');
 assert.equal(hi(false).pickup,'U-Tapao');
 assert.equal(hi(false).destination,'');
 assert.deepEqual(Object.keys(hi(false).destinations),['BKK','DMK','Park Nine','Phyathai 2 Hospital']);
 assert.deepEqual(Object.keys(hi(true).destinations),['BKK','DMK','โรงแรม','Phyathai 2 Hospital']);
 assert.equal(transportDefaults([hotel],'2027-01-05',false,'HO').destination,'U-Tapao');
});
test('new transfers default to the selected hotel and U-Tapao without guessing ambiguous stays',()=>{
 const date='2027-01-05';
 const hotel={type:'Hotel',vendor:'Kantary',details:{checkOut:date}};
 const other={type:'Hotel',vendor:'Other'};
 const blank={pickup:'',destination:'U-Tapao'};
 assert.deepEqual(transportDefaults([hotel],date),{pickup:'Kantary',destination:'U-Tapao'});
 assert.equal(transportDefaults([other,hotel],date).pickup,'Kantary');
 assert.deepEqual(transportDefaults([hotel,other],'2027-01-06'),blank);
 assert.deepEqual(transportDefaults([hotel],date,true),blank);
 assert.deepEqual(transportDefaults([{...hotel,status:'Cancelled'}],date),blank);
 assert.deepEqual(transportDefaults([],date),blank);
});
import {crewAirport,composeRotationEmail,emailTemplatesByStep} from '../lib/fvsb-mail.mjs';

test('nearest airport uses the unique crew details row and only fills the home leg',()=>{
 const p={name:'Demo Crew'},row=['','Demo Crew','','','','','','BFV'];
 const nearest=crewAirport({rows:[row]},p);
 assert.equal(routeText('HO',nearest,{destination:'DMK'}),'BFV (บุรีรัมย์) → DMK (ดอนเมือง)');
 assert.equal(routeText('HI',nearest,{origin:'DMK'}),'DMK (ดอนเมือง) → BFV (บุรีรัมย์)');
 assert.match(routeText('HO',nearest,{origin:'KKC'}),/^KKC/);
 assert.throws(()=>crewAirport({rows:[row,row]},p));
 assert.throws(()=>crewAirport({rows:[]},p));
});
test('five individual sections keep booking members, training and permits separate',()=>{
 const row={m:{rotationId:'r',id:'a',services:['Flight']}};
 const b={type:'Flight',rotationId:'r',movementId:'b',members:['a'],status:'Confirmed',travellers:[{movementId:'a',pnr:'TEST1',travelCue:'TC1'},{movementId:'b',pnr:'TEST2'}]};
 const s={tasks:[{rotationId:'r',movementId:'a',evidence:'Urgent Work Permit'},{rotationId:'r',movementId:'b',workflow:'Training'}],bookings:[b,{...b,type:'Hotel',status:'Cancelled'}]};
 const items=individualServices(s,row,()=>false);
 assert.deepEqual(items.map(x=>x.applicable),[true,false,false,false,true]);
 assert.equal(items[0].finished,false);
 assert.equal(items[0].complete,0);
 assert.equal(items[4].finished,false);
 assert.deepEqual(passengerTicket(b,'a'),{pnr:'TEST1',ref:'TC1'});
});
test('empty transportation draft is independent of hotel and other services',()=>{
 assert.ok(emailTemplatesByStep[4].includes('transportation'));
 assert.deepEqual(composeRotationEmail({template:'transportation'}),{to:'',cc:'',bcc:'',body:'',subject:''});
});

test('a confirmed flight still needs the request, reconfirmation and ticket checks',()=>{
 const row={m:{rotationId:'r',id:'a',services:['Flight']}};
 const base={rotationId:'r',movementId:'a',workflow:'Flight',status:'Confirmed'};
 const s={tasks:[{...base,service:'Flight'}],bookings:[{...base,type:'Flight'}]};
 const flight=()=>individualServices(s,row,t=>t.status==='Confirmed')[0];
 assert.equal(flight().finished,false);
 s.tasks.push({...base,key:'r:a:flight-step-request'},{...base,key:'r:a:flight-step-options'});
 assert.equal(flight().total,4);
 assert.equal(flight().finished,false);
 s.tasks.push({...base,key:'r:a:flight-step-ticket'});
 assert.equal(flight().finished,true);
});

test('progress counts the same checkboxes as the panel, independent of bookings and extra tasks',()=>{
 const row={m:{id:'a',rotationId:'r',services:['Hotel','Transportation','Flight']}};
 const t={movementId:'a',rotationId:'r',status:'Completed'};
 const tasks=[{...t,service:'Hotel'},{...t,service:'Transportation',status:'In Progress'},
   {...t,workflow:'Hotel',key:'r:a:hotel-step-rooming'},{...t,service:'Meals',status:'Cancelled'},
   {...t,service:'Flight'}, {...t,workflow:'Flight',key:'r:a:thai-inbound-Flight-terms'},
   {...t,workflow:'Flight',key:'r:a:thai-inbound-Flight-ticket'},
   {...t,workflow:'Flight',key:'r:a:thai-inbound-Flight-request'}];
 const bookings=[{...t,type:'Hotel'},{...t,type:'Hotel',status:'Planned'},{...t,type:'Flight'}];
 const read=()=>individualServices({tasks,bookings},row,task=>task.status==='Completed');
 assert.deepEqual(checkProgress(read()),{n:6,total:7,complete:false});
 assert.equal(read()[0].finished,true);
 assert.equal(read()[1].checks.length,3);
 tasks[1].status='Completed';
 assert.deepEqual(checkProgress(read()),{n:7,total:7,complete:true});
 tasks[0].status='Not Started';
 assert.deepEqual(checkProgress(read()),{n:6,total:7,complete:false});
});
test('restricted and withdrawn tasks do not add invisible checks',()=>{
 const row={m:{id:'a',rotationId:'r',services:[]}};
 const t={movementId:'a',rotationId:'r',status:'Completed'};
 const tasks=[{...t,service:'Training',withdrawn:true},{...t,service:'Medical'},{...t,evidence:'Visa'}];
 const items=individualServices({tasks,bookings:[]},row,()=>true,{medical:false,personal:false});
 assert.deepEqual(checkProgress(items),{n:0,total:0,complete:false});
});

test('single flight line fills route and times without guessing from multiple options',()=>{
 const expected={flightNo:'FD3523',origin:'BFV',destination:'DMK',time:'08:30',arrivalTime:'09:25'};
 assert.deepEqual(parseFlightLine('FD3523 BFV DMK 0830 0925'),expected);
 assert.deepEqual(parseFlightLine(' fd 3523  bfv DMK 08:30 09:25 '),expected);
 assert.equal(parseFlightLine('FD3523 BFV DMK 2580 0925'),null);
 assert.equal(parseFlightLine('FD3523 BFV DMK 0830 0925 // FD3521 BFV DMK 1540 1630'),null);
 assert.equal(parseFlightLine('FD3523'),null);
});

import {airportMatch,crewRecipient} from '../lib/fvsb-mail.mjs';
test('unique reversed short name suggests only airport data, not a manifest recipient',()=>{
 const p={name:'Family Given Middle'},row=['','Given Family','','','','','','BOM-BKK & BKK-BOM','','','test@example.org'];
 const roster={rows:[row]};
 assert.deepEqual(airportMatch(roster,p,[p]),{airport:row[7],suggestedName:row[1]});
 assert.throws(()=>crewRecipient(roster,p));
 assert.throws(()=>airportMatch(roster,p,[p,{name:'Family Given Other'}]));
 assert.throws(()=>airportMatch({rows:[row,row]},p));
 assert.throws(()=>airportMatch(roster,{name:'Family Other Middle'}));
 const exact=[...row];exact[1]=p.name;exact[7]='BFV';
 assert.deepEqual(airportMatch({rows:[row,exact]},p),{airport:'BFV'});
});
test('round-trip airports show only the relevant leg and respect booked airports',()=>{
 const route='BOM-BKK & BKK-BOM';
 assert.equal(routeText('HI',route),'BKK (สุวรรณภูมิ) → BOM (มุมไบ)');
 assert.equal(routeText('HO',route),'BOM (มุมไบ) → BKK (สุวรรณภูมิ)');
 assert.equal(routeText('HI',route,{origin:'DMK'}),'DMK (ดอนเมือง) → BOM (มุมไบ)');
});

import {airportLeg,routeDiffers} from '../lib/fvsb-service-flow.mjs';
test('Bangkok alternatives follow movement direction without choosing an airport',()=>{
 const route='UTH-BKK/DMK & BKK/DMK-UTH';
 assert.equal(routeText('HO',route),'UTH (อุดรธานี) → BKK (สุวรรณภูมิ) หรือ DMK (ดอนเมือง)');
 assert.equal(routeText('HI',route),'BKK (สุวรรณภูมิ) หรือ DMK (ดอนเมือง) → UTH (อุดรธานี)');
 assert.deepEqual(airportLeg('HO','DMK / BKK – KKC & KKC - BKK/DMK'),{origin:'KKC',destination:'BKK/DMK'});
 for(const code of ['BKK','DMK']){
   assert.equal(routeDiffers(airportLeg('HO',route),{destination:code}),false);
   assert.equal(routeDiffers(airportLeg('HI',route),{origin:code}),false);
 }
 assert.equal(routeText('HI',route,{origin:'DMK'}),'DMK (ดอนเมือง) → UTH (อุดรธานี)');
 assert.equal(routeDiffers(airportLeg('HI',route),{origin:'UTP'}),true);
});
