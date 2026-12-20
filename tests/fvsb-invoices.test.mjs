import test from 'node:test';
import assert from 'node:assert/strict';
import {flightInvoices,invoiceTotals} from '../lib/fvsb-invoices.mjs';
const flight={id:'f',type:'Flight',date:'2026-12-12',movementId:'a',members:['a','b'],currency:'THB',cost:50000,
 travellers:[{movementId:'a',pnr:'ABC',travelCue:'TC1'},{movementId:'b',pnr:'DEF',travelCue:'TC2'}]};
const state={people:[{id:1,name:'Alex'},{id:2,name:'Demo'}],movements:[{id:'a',personId:1},{id:'b',personId:2}],rotations:[],
 bookings:[flight,{type:'Hotel'}],financial:[{bookingId:'f',currency:'THB',amount:50500,reference:'INV-1',status:'Pending'}]};
test('one group cost, searchable passenger references and independent invoice number',()=>{
 const rows=flightInvoices(state);
 assert.equal(rows.length,1);
 assert.deepEqual(rows[0].passengers.map(p=>[p.name,p.pnr,p.ref]),[['Alex','ABC','TC1'],['Demo','DEF','TC2']]);
 for(const q of ['tc2','def','inv-1','alex'])assert.ok(rows[0].search.includes(q));
 assert.equal(rows[0].status,'variance');
 assert.deepEqual(invoiceTotals(rows),[{code:'THB',booked:50000,invoiced:50500,delta:500,compared:1}]);
});
test('different currencies, unbilled and cancelled flights do not contribute to variance',()=>{
 const rows=flightInvoices({...state,bookings:[flight,{...flight,id:'c',status:'Cancelled'},{...flight,id:'d'}],
 financial:[{...state.financial[0],currency:'USD'},{...state.financial[0],bookingId:'c'}]});
 assert.deepEqual(invoiceTotals(rows),[{code:'THB',booked:100000,invoiced:0,delta:0,compared:0},{code:'USD',booked:0,invoiced:50500,delta:0,compared:0}]);
});
import {applyFvsb,emptyFvsb} from '../lib/fvsb-model.mjs';
import {randomUUID} from 'node:crypto';
test('a changed Travel Cue reference reopens review without changing invoice number',()=>{
 let s=emptyFvsb();
 const run=(action,input)=>{
   s=applyFvsb(s,{action,input},{actor:'demo',id:randomUUID,now:'2026-12-01T10:00:00Z'}).state;
 };
 run('rotation',{date:'2026-12-15'});
 const rotationId=s.rotations[0].id;
 run('booking',{type:'Flight',rotationId,date:'2026-12-14',cost:30000,status:'Planned',vendor:'Travel Cue',details:{travelCue:'TC1'}});
 run('financial',{bookingId:s.bookings[0].id,rotationId,vendor:'Travel Cue',amount:30000,reference:'INV-001',status:'Reconciled'});
 run('booking',{...s.bookings[0],details:{travelCue:'TC2'}});
 assert.equal(s.financial[0].status,'Pending');
 assert.equal(s.financial[0].reference,'INV-001');
});

import {plannerInvoices} from '../lib/fvsb-invoices.mjs';
test('planner groups active invoice records by rotation, service and passenger',()=>{
 const m={id:'b',rotationId:'r'};
 const s={bookings:[{...flight,rotationId:'r'},{id:'h',type:'Hotel',movementId:'b',rotationId:'r'},
  {id:'h2',type:'Hotel',members:['b'],rotationId:'r'},
  {id:'c',type:'Transportation',movementId:'b',rotationId:'r',status:'Cancelled'},
  {id:'d',type:'Transportation',movementId:'b',rotationId:'other'}],
 financial:[...state.financial,{bookingId:'h',reference:'H',status:'Reconciled'}]};
 const list=()=>plannerInvoices(s)(m);
 assert.deepEqual(list().map(x=>x.status),['pending','missing','none']);
 assert.equal(list()[0].items.length,1);
 s.financial.push({bookingId:'h2',reference:'H2',status:'Pending'});
 assert.equal(list()[1].status,'pending');
 s.financial.at(-1).status='Reconciled';
 assert.equal(list()[1].status,'matched');
 assert.equal(plannerInvoices(s)({...m,id:'a'})[1].status,'none');
});
