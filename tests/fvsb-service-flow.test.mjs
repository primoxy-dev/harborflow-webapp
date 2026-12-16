import test from 'node:test';
import assert from 'node:assert/strict';
import {individualServices,routeText,passengerTicket} from '../lib/fvsb-service-flow.mjs';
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
 assert.ok(items[0].finished);
 assert.equal(items[4].finished,false);
 assert.deepEqual(passengerTicket(b,'a'),{pnr:'TEST1',ref:'TC1'});
});
test('empty transportation draft is independent of hotel and other services',()=>{
 assert.ok(emailTemplatesByStep[4].includes('transportation'));
 assert.deepEqual(composeRotationEmail({template:'transportation'}),{to:'',cc:'',bcc:'',body:'',subject:''});
});

test('a confirmed flight still needs the route and ticket checks',()=>{
 const row={m:{rotationId:'r',id:'a',services:['Flight']}};
 const base={rotationId:'r',movementId:'a',workflow:'Flight',status:'Confirmed'};
 const s={tasks:[{...base,service:'Flight'}],bookings:[{...base,type:'Flight'}]};
 const flight=()=>individualServices(s,row,t=>t.status==='Confirmed')[0];
 assert.equal(flight().finished,false);
 s.tasks.push({...base,key:'r:a:flight-step-list'});
 assert.equal(flight().finished,false);
 s.tasks.push({...base,key:'r:a:flight-step-ticket'});
 assert.equal(flight().finished,true);
});
