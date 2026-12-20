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
 assert.match(draft.to,/demo@example.org/);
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

import {restoreQuoteTo} from '../lib/fvsb-mail.mjs';
test('restore blank flight quote To on existing drafts without replacing the edited message or Cc',()=>{
 const draft={to:'',cc:'team@example.org',body:'Edited message'};
 const state={contacts:[{organization:'Travel Cue',email:'supplier@example.org'}]};
 assert.deepEqual(restoreQuoteTo(state,draft),{...draft,to:'supplier@example.org'});
 state.quoteRecipients={to:'configured@example.org'};
 assert.equal(restoreQuoteTo(state,draft).to,'configured@example.org');
 state.mailTemplates=[{template:'flight-request',to:'custom@example.org'}];
 assert.equal(restoreQuoteTo(state,draft).to,'custom@example.org');
 assert.equal(restoreQuoteTo(state,{...draft,to:'manual@example.org'}).to,'manual@example.org');
 assert.equal(restoreQuoteTo({contacts:[...state.contacts,{name:'Travel Cue',email:'other@example.org'}]},draft).to,'');
});

import {itineraryFields} from '../lib/fvsb-ticket.mjs';
test('Travel Cue single sector table reads departure day and separate airline and agency references',()=>{
 const head='Agency Reference : 1234567 Travel Itinerary Sector Flight No. Timing Class Departure Date Arrival Date ';
 const sector='UTH-DMK FD 3359 08:30 - 09:35 Economy 14-Jan-27 14-Jan-27 ';
 const tail='Detailed Itinerary Airline Reference : DEM001';
 assert.deepEqual(itineraryFields(head+sector+tail),{flightNo:'FD3359',airline:'Thai AirAsia',origin:'UTH',destination:'DMK',date:'2027-01-14',time:'08:30',arrivalTime:'09:35',pnr:'DEM001',travelCue:'1234567'});
 assert.equal(itineraryFields(head+sector+sector+tail).travelCue,undefined);
});
