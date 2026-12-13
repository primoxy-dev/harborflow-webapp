import test from 'node:test';
import assert from 'node:assert/strict';
import {composeRotationEmail,emailTemplatesByStep,exportRotationEmail} from '../lib/fvsb-mail.mjs';
import {applyFvsb,emptyFvsb} from '../lib/fvsb-model.mjs';

test('every flow step has a template and travel dates are taken from the selected flight',()=>{
  assert.equal(emailTemplatesByStep.length,9);
  assert(emailTemplatesByStep.every(list=>list.length));
  const draft=composeRotationEmail({template:'outbound-travel',rotationDate:'2026-12-15',movement:{direction:'Outbound'},
    person:{name:'Sample Crew'},flight:{date:'2026-12-16',time:'07:25',status:'Confirmed',
      details:{flightNo:'FD3148',origin:'DMK',destination:'CJM',arrivalTime:'08:30'}}});
  assert.match(draft.subject,/15 Dec 2026/);
  assert.match(draft.body,/Flight date: 16 Dec 2026/);
  assert.match(draft.body,/FD3148/);
  assert.doesNotMatch(draft.body,/attached/i);
});

test('the outgoing draft contains both selected files and rejects missing evidence',async()=>{
  const fields={to:'sample@example.com',cc:'',subject:'ตัวอย่าง',body:'Crew change details'};
  const ticket=new File(['%PDF-sample'],'ticket.pdf');
  const manifest=new File(['%PDF-sample-manifest'],'manifest.pdf');
  await assert.rejects(exportRotationEmail('outbound-travel',fields,{ticket}),/Helicopter Manifest/);
  const eml=await exportRotationEmail('outbound-travel',fields,{ticket,manifest});
  assert.match(eml,/^X-Unsent: 1\r\n/);
  assert.match(eml,/filename="E-ticket.pdf"/);
  assert.match(eml,/filename="Helicopter-Manifest.pdf"/);
  assert.match(eml,new RegExp(Buffer.from('%PDF-sample-manifest').toString('base64').replace(/[+]/g,'\\+')));
});

test('a saved draft belongs to its author, rotation, step, template and recipient',()=>{
  let state=emptyFvsb(), sequence=0;
  const run=(action,input,actor='editor')=>{
    const change=applyFvsb(state,{action,input},{id:()=>String(++sequence),now:'2026-12-13T08:00:00Z',actor});
    state=change.state;
    return change.result.id;
  };
  const rotationId=run('rotation',{date:'2026-12-15'});
  const draft={rotationId,step:0,template:'crew-list',to:'crew@example.com',cc:'',subject:'Crew list',body:'Confirm the rotation.'};
  run('email-draft',draft);
  run('email-draft',{...draft,subject:'Revised crew list'});
  run('email-draft',draft,'another-editor');
  assert.equal(state.emailDrafts.length,2);
  assert.equal(state.emailDrafts.find(row=>row.actor==='editor').subject,'Revised crew list');
  assert.throws(()=>run('email-draft',{...draft,template:'manifest'}),/Invalid email template/);
  assert.throws(()=>run('email-draft',{...draft,step:4,template:'inbound-ticket'}),/matching the email template/);
});
