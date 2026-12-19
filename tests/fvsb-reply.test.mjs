import test from 'node:test';
import assert from 'node:assert/strict';
import {readFlightReply} from '../lib/fvsb-reply-reader.mjs';
import {flightReply,threadHeaders} from '../lib/fvsb-reply.mjs';
import {exportRotationEmail} from '../lib/fvsb-mail.mjs';

const headers=['From: Travel <sender@example.org>','Reply-To: desk@example.org','To: Me <me@example.org>,Team <team@example.org>',
  'Cc: TEAM@example.org, admin@example.org','Bcc: hidden@example.org','Message-ID: <latest@example.org>',
  'References: <first@example.org>','Subject: Re: Flight reservation'].join('\r\n');
const parse=message=>readFlightReply({name:'reply.eml',data:Buffer.from(message).toString('base64')},'me@example.org');
test('Reply All keeps the conversation, removes self, duplicate recipients, blind copies and attachments',async()=>{
 const m=await parse(headers+'\r\nContent-Type: multipart/mixed; boundary="test"\r\n\r\n--test\r\nContent-Type: text/plain\r\n\r\nLatest fare\r\n--test\r\nContent-Disposition: attachment; filename="demo.pdf"\r\nContent-Type: application/pdf\r\n\r\nprivate data\r\n--test--\r\n');
 for(const step of ['flight-reconfirm','flight-issue']){
   const draft=flightReply(step,m);
   assert.equal(draft.subject,'Re: Flight reservation');
   assert.equal(draft.to,'desk@example.org');
   assert.equal(draft.cc,'team@example.org; admin@example.org');
   assert.match(draft.body,step==='flight-issue'?/issue the tickets/:/reconfirm the latest fare/);
   assert.match(draft.body,/Latest fare/);
   assert.doesNotMatch(draft.body,/private data|hidden@example/);
   const eml=await exportRotationEmail(step,draft,{});
   assert.match(eml,/In-Reply-To: <latest@example.org>\r\nReferences: <first@example.org>\r\n <latest@example.org>/);
   assert.doesNotMatch(eml,/Bcc:|Content-Disposition: attachment/i);
 }
});
test('missing thread IDs, malformed uploads and unsafe header values',async()=>{
 const m=await parse('From: desk@example.org\r\nSubject: Fare\r\nContent-Type: text/html\r\n\r\n<p>Latest fare</p>');
 assert.equal(m.body,'Latest fare');
 assert.equal(flightReply('flight-issue',m).reply,null);
 assert.deepEqual(threadHeaders({messageId:'<x@a>\r\nBcc: x@example.org'}),[]);
 await assert.rejects(parse('not an email'));
 await assert.rejects(readFlightReply({name:'invalid.msg',data:'YWJj'}));
});

// In-memory Outlook compound file with three UTF-16 MAPI streams.
test('read MSG headers and plain body for the same reply workflow',async()=>{
 const bytes=Buffer.alloc(27*512);
 const u=(offset,n)=>bytes.writeInt32LE(n,offset);
 bytes.write('d0cf11e0a1b11ae1',0,'hex');
 bytes.write('3e000300feff09000600',24,'hex');
 u(44,1);u(48,1);u(56,4096);u(60,-2);u(68,-2);
 bytes.fill(255,76,1024);u(76,0);u(512,-3);u(516,-2);
 function entry(i,name,start,content){
   const offset=1024+i*128;
   bytes.write(name,offset,'utf16le');bytes.writeUInt16LE(2*(name.length+1),offset+64);
   bytes[offset+66]=i?2:5;bytes[offset+67]=1;
   u(offset+68,-1);u(offset+72,i>0&&i<3?i+1:-1);u(offset+76,i?-1:1);u(offset+116,start);
   if(!i)return;
   u(offset+120,4096);
   for(let j=0;j<8;j++)u(512+4*(start+j),j===7?-2:start+j+1);
   bytes.write(content.padEnd(2048,' '),(start+1)*512,'utf16le');
 }
 entry(0,'Root Entry',-2);
 entry(1,'__substg1.0_007D001F',2,headers+'\r\n\r\n');
 entry(2,'__substg1.0_1000001F',10,'Latest fare');
 entry(3,'__substg1.0_0037001F',18,'Re: Flight reservation');
 const mail=await readFlightReply({name:'latest.msg',data:bytes.toString('base64')},'me@example.org');
 assert.equal(mail.replyTo,'desk@example.org');
 assert.equal(mail.messageId,'<latest@example.org>');
 assert.equal(mail.body,'Latest fare');
});

test('reply preview requires personal access and does not write to the workspace',async()=>{
 const {fvsbRoute}=await import('../lib/fvsb-api.mjs');
 const input={action:'fvsb.reply',file:{name:'demo.eml',data:Buffer.from(headers+'\r\n\r\nOffer').toString('base64')}};
 for(const [role,personal,status] of [['coordinator',false,403],['viewer',true,403],['coordinator',true,200]]){
   const sql={query:async query=>{assert.match(query,/^SELECT role, personal/);return [{role,personal}];}};
   const res=await fvsbRoute({sql,login:'me@example.org',grant:{role:'editor'},input});
   assert.equal(res.status,status);
   if(status===200)assert.equal((await res.json()).replyTo,'desk@example.org');
 }
});
