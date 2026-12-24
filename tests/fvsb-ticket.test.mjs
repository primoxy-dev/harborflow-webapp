import test from 'node:test';
import assert from 'node:assert/strict';
import {ticketFields} from '../lib/fvsb-ticket.mjs';
import {composeRotationEmail,emailTemplatesByStep,emailTemplates} from '../lib/fvsb-mail.mjs';

test('extract a single flight and its references from selectable ticket text',()=>{
 assert.deepEqual(ticketFields('Travel Cue Ref. TC-096-01\nPNR: DEM001\nFD 3523 BFV DMK 0830 0925'),{
   flightNo:'FD3523',origin:'BFV',destination:'DMK',time:'08:30',arrivalTime:'09:25',pnr:'DEM001',travelCue:'TC-096-01'
 });
 assert.deepEqual(ticketFields('PNR DEM001 PNR DEM002 FD3523 BFV DMK 0830 0925 FD3521 BFV DMK 1540 1630'),{});
});
test('flight supplier drafts include a separate reconfirmation request',()=>{
 assert.deepEqual(emailTemplatesByStep[4].filter(id=>emailTemplates[id].role==='flight'),['flight-request','flight-reconfirm','flight-issue']);
 const draft=composeRotationEmail({template:'flight-reconfirm',rotationDate:'2026-12-15',contacts:[{workflowRole:'flight',email:'demo@example.org'}]});
 assert.match(draft.body,/reconfirm the latest fare/);

});

import {quoteChoices,quoteBody} from '../lib/fvsb-mail.mjs';
test('request groups flight options by active passenger, retaining the primary passenger first',()=>{
 const b={rotationId:'r',movementId:'a',members:['a','b'],type:'Flight',date:'2026-12-21',time:'08:30',id:'f',
  details:{origin:'BFV',destination:'DMK',flightNo:'FD3523',arrivalTime:'09:25'},
  travellers:[{movementId:'b',option:'FD3251 KKC DMK 0850 0950 // TG45 KKC BKK 1540 1640'}]};
 const s={people:[{id:'x',name:'Alex Demo'},{id:'y',name:'Ms. B Demo'}],
 movements:[{id:'a',rotationId:'r',active:true,personId:'x'},{id:'b',rotationId:'r',active:true,personId:'y'},
 {id:'c',rotationId:'r',active:false},{id:'d',rotationId:'other',active:true}],
 bookings:[b,{...b,id:'other',rotationId:'other'},{...b,id:'cancel',status:'Cancelled'}]};
 const rows=quoteChoices(s,'r','b');
 assert.deepEqual(rows.map(x=>x.movementId),['b','a']);
 assert.equal(quoteBody(rows),'Good day,\n\nKindly arrange the flights as per below.\n\n1. MS. B DEMO\n\nMON 21 DEC FD3251 KKC DMK 0850 0950 // TG45 KKC BKK 1540 1640\n\n2. MR. ALEX DEMO\n\nMON 21 DEC FD3523 BFV DMK 0830 0925');
});

test('all flight stages share supplier headers while preserving their own body',()=>{
 const bodies=new Set();
 for(const template of emailTemplatesByStep[4].filter(id=>emailTemplates[id].role==='flight')){
  const draft=composeRotationEmail({template,mailSettings:{rotations:[{id:'r',date:'2027-01-05'}],movements:[{rotationId:'r',active:true}],quoteRecipients:{to:'supplier@example.org'},defaultCc:'other@example.org; fvsb-admin.tha@example.org'},rotationDate:'2027-01-05',contacts:[{workflowRole:'flight',email:'demo@example.org'}]});
  assert.equal(draft.to,'supplier@example.org');
  assert.equal(draft.cc,'fvsb-admin.tha@example.org');
  assert.equal(draft.subject,"FSO Suksan Salamander / Flight reservation of 1st crew change on 5 Jan'27");
  bodies.add(draft.body);
 }
 assert.equal(bodies.size,3);
});

import {itineraryFields} from '../lib/fvsb-ticket.mjs';
test('Travel Cue single sector table reads departure day and separate airline and agency references',()=>{
 const head='Agency Reference : 1234567 Travel Itinerary Sector Flight No. Timing Class Departure Date Arrival Date ';
 const sector='UTH-DMK FD 3359 08:30 - 09:35 Economy 14-Jan-27 14-Jan-27 ';
 const tail='Detailed Itinerary Airline Reference : DEM001';
 assert.deepEqual(itineraryFields(head+sector+tail),{flightNo:'FD3359',airline:'Thai AirAsia',origin:'UTH',destination:'DMK',date:'2027-01-14',time:'08:30',arrivalTime:'09:35',pnr:'DEM001',travelCue:'1234567'});
 assert.equal(itineraryFields(head+sector+sector+tail).travelCue,undefined);
});

test('flight subjects follow planner order, published numbers and January reset',()=>{
 const rotations=[{id:'a',date:'2026-12-25',publishedNumber:7},{id:'b',date:'2027-01-05'},{id:'c',date:'2027-01-08'}];
 const mailSettings={rotations,movements:rotations.map(r=>({rotationId:r.id,active:true}))};
 const subject=r=>composeRotationEmail({template:'flight-request',rotationId:r.id,rotationDate:r.date,mailSettings,flight:{date:'2026-12-24'}}).subject;
 assert.match(subject(rotations[0]),/7th crew change on 25 Dec'26$/);
 assert.match(subject(rotations[1]),/1st crew change on 5 Jan'27$/);
 assert.match(subject(rotations[2]),/2nd crew change on 8 Jan'27$/);
 mailSettings.movements[1].active=false;
 assert.match(subject(rotations[2]),/1st crew change on 8 Jan'27$/);
});

import {invoiceFlight,invoiceFlightText} from '../lib/fvsb-service-flow.mjs';
test('invoice flight text uses the actual ticket day and formats old dates without changing notes',()=>{
 const ticket={flightNo:'VZ214',airline:'Thai Vietjet Air',origin:'BKK',destination:'KKC',date:'2027-01-05',time:'17:25',arrivalTime:'18:30'};
 const expected='Thai Vietjet Air · VZ214 · BKK → KKC · 05.JAN.2027 · 17:25–18:30';
 const booking={date:'2027-01-06',details:{}};
 assert.equal(invoiceFlight(booking,'ADD → ONS',ticket),expected);
 assert.equal(invoiceFlight({...ticket,details:ticket}),expected);
 assert.equal(invoiceFlight(booking,'2027-01-06',ticket),expected);
 assert.equal(invoiceFlight(booking,'VZ207 · 2027-01-04 · note',ticket),'VZ207 · 04.JAN.2027 · note');
 assert.equal(invoiceFlightText('2028-02-29 / 2027-02-29'),'29.FEB.2028 / 2027-02-29');
});
test('ticket add-ons heading is not an airport pair',async()=>{
 const {itineraryFields}=await import('../lib/fvsb-ticket.mjs');
 assert.equal(itineraryFields('ADD-ONS').origin,undefined);
 assert.equal(itineraryFields('ADD-ONS BKK-KKC').destination,'KKC');
});
