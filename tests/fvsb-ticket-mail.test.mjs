import test from 'node:test';
import assert from 'node:assert/strict';
import {ticketMail} from '../lib/fvsb-ticket-mail.mjs';
import {itineraryFields} from '../lib/fvsb-ticket.mjs';
import {fvsbRoute} from '../lib/fvsb-api.mjs';

const asFile=(name,raw)=>({name,data:Buffer.from(raw).toString('base64')});
const eml=(attachments)=>asFile('test.eml',['Subject: Travel Cue Ref: DEMO-11','Content-Type: multipart/mixed; boundary="test"','','--test','Content-Type: text/plain','','PNR: DEM001','Flight date: 14 Dec 2026','FD3523 BFV DMK 0830 0925','From: previous@example.org','PNR: OLD123',
 ...attachments.flatMap(([name,data,mode='attachment'])=>['--test','Content-Disposition: '+mode+'; filename="'+name+'"','Content-Transfer-Encoding: base64','',Buffer.from(data).toString('base64')]),'--test--',''].join('\r\n'));
test('EML finds a ticket by signature and uses only the latest message for supplemental fields',async()=>{
 const file=eml([['ticket.pdf','%PDF-1.7'],['not.pdf','bad'],['logo.png',Buffer.from('89504e470d0a1a0a','hex'),'inline']]);
 const out=await ticketMail(file);
 assert.deepEqual(out.files,[asFile('ticket.pdf','%PDF-1.7')]);
 assert.deepEqual(out.fields,{date:'2026-12-14',pnr:'DEM001',travelCue:'DEMO-11',flightNo:'FD3523',origin:'BFV',destination:'DMK',time:'08:30',arrivalTime:'09:25',airline:'Thai AirAsia'});
 assert.ok(!JSON.stringify(out).includes('previous@example'));
});
test('do not assign shared email refs across multiple documents or invalid files',async()=>{
 const out=await ticketMail(eml([['a.pdf','%PDF-A'],['b.pdf','%PDF-B']]));
 assert.equal(out.files.length,2);
 assert.deepEqual(out.fields,{});
 assert.equal((await ticketMail(eml([]))).files.length,0);
 await assert.rejects(ticketMail(asFile('ticket.msg','Not MSG')));
 assert.deepEqual(itineraryFields('PNR TEST01 PNR TEST02 Flight date: 31 FEB 2026'),{});
});
test('MSG attachment in a synthetic Outlook compound document',async()=>{
 const bytes=Buffer.alloc(19*512);
 const u=(offset,n)=>bytes.writeInt32LE(n,offset);
 bytes.write('d0cf11e0a1b11ae1',0,'hex');
 bytes.write('3e000300feff09000600',24,'hex');
 u(44,1);u(48,1);u(56,4096);u(60,-2);u(68,-2);
 bytes.fill(255,76,1024);u(76,0);u(512,-3);u(516,-2);
 function entry(i,name,start){
   const offset=1024+i*128;
   bytes.write(name,offset,'utf16le');bytes.writeUInt16LE(2*(name.length+1),offset+64);
   bytes[offset+66]=[5,1,2,2][i];bytes[offset+67]=1;
   u(offset+68,-1);u(offset+72,i===2?3:-1);u(offset+76,i<2?i+1:-1);u(offset+116,start);
   if(i<2)return;
   u(offset+120,4096);
   for(let j=0;j<8;j++)u(512+4*(start+j),j===7?-2:start+j+1);
 }
 entry(0,'Root Entry',-2);
 entry(1,'__attach_version1.0_#00000000',0);
 entry(2,'__substg1.0_3707001F',2);
 entry(3,'__substg1.0_37010102',10);
 bytes.write('Ticket.pdf',3*512,'utf16le');
 bytes.write('%PDF-1.7',11*512);
 const result=await ticketMail(asFile('demo.msg',bytes));
 assert.equal(result.files[0].name,'Ticket.pdf');
 assert.deepEqual(Buffer.from(result.files[0].data,'base64'),bytes.subarray(11*512));
});
test('ticket preview requires personal edit permissions and does not write to storage',async()=>{
 const input={action:'fvsb.ticketMail',file:eml([['test.pdf','%PDF-test']])};
 for(const [role,personal,status] of [['coordinator',false,403],['viewer',true,403],['coordinator',true,200]]){
   const sql={query:async query=>{assert.match(query,/^SELECT role, personal/);return [{role,personal}];}};
   const res=await fvsbRoute({sql,login:'demo',grant:{role:'editor'},input});
   assert.equal(res.status,status);
 }
});

import {invoiceFields} from '../lib/fvsb-ticket.mjs';
test('invoice form extracts labelled billing fields in minor units and keeps document and travel dates distinct',()=>{
 assert.deepEqual(invoiceFields('Booking type: Training Document No. INV-096-01 Document Date 10 Dec 2026 Flight Date 14 Dec 2026 THB Amount 3,200.00 Taxes 224.00 Total 3424.00 Credit Note 100.00'),
 {bookingType:'Training',reference:'INV-096-01',documentDate:'2026-12-10',currency:'THB',fare:320000,taxes:22400,credit:10000});
 assert.deepEqual(invoiceFields('PNR DEM001 Travel Cue Ref: TC-01 Flight Date 14 Dec 2026'),{});
 assert.deepEqual(invoiceFields('Document No. INV-1 Document No. INV-2 Document Date: 31 FEB 2026'),{});
});

test('recognize Service Eng. and VISA on supplier invoices',()=>{
 for(const type of ['Service Eng.','VISA'])assert.equal(invoiceFields('Booking type: '+type).bookingType,type);
});
