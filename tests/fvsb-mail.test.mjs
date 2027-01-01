import test from 'node:test';
import assert from 'node:assert/strict';
import {withDefaultCc,joiningDraft,joiningTemplate,crewRecipient,composeRotationEmail,emailTemplatesByStep,exportRotationEmail} from '../lib/fvsb-mail.mjs';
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

test('HO joining uses a unique full roster name and validates one address',()=>{
  const user={name:'  Demo   Crew ',email:'ignore@example.com'};
  const row=['1','Mr. DEMO CREW','Deck','','','','','','','','right@example.com'];
  assert.equal(crewRecipient({rows:[row]},user),'right@example.com');
  assert.throws(()=>crewRecipient({rows:[row,row]},user));
  assert.throws(()=>crewRecipient({rows:[row]},{name:'Demo'}));
  assert.throws(()=>crewRecipient({rows:[[...row.slice(0,10),'']]},user));
  assert.throws(()=>crewRecipient({rows:[[...row.slice(0,10),'x@example.org;y@example.org']]},user));
});
test('HO joining keeps the bold note and date format, but no fixed recipient when reusing',async()=>{
  const person={name:'Demo Crew'},date='2026-12-01';
  const draft=joiningDraft(date,person,{cc:'ops@example.org'});
  assert.equal(draft.subject,"FSO Suksan Salamander / crew change chopper manifest on 1 Dec'26 (joining)");
  assert.ok(draft.body.startsWith('Dear Khun Demo,'));
  assert.ok(draft.body.includes('1 Dec’26 is attached'));
  draft.to='demo@example.org';
  const master={...draft,...joiningTemplate(date,person,draft)};
  assert.equal(master.to,'');
  const next=joiningDraft('2027-01-05',{name:'New Guest'},master);
  assert.match(next.subject,/5 Jan'27/);
  assert.match(next.body,/Dear Khun New,/);
  assert.match(next.body,/5 Jan’27/);
  assert.equal(next.cc,'ops@example.org');
  await assert.rejects(exportRotationEmail('ho-joining',draft,{}),/Manifest/);
  const eml=await exportRotationEmail('ho-joining',draft,{manifest:new File(['%PDF-demo'],'file.pdf')});
  const html=Buffer.from(eml.split('Content-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n')[1].split('\r\n--')[0],'base64').toString();
  assert.match(html,/<b>Note : any personnel.*confirmed\.<\/b>/);
  assert.match(eml,/Helicopter-Manifest.pdf/);
});
test('HI leaving uses the rotation and first name, requires a manifest and resets the recipient',async()=>{
  const template='hi-leaving',rotationDate='2026-12-01',person={name:'Mr. Sample Guest'};
  assert.ok(emailTemplatesByStep[0].includes(template));
  const draft=composeRotationEmail({template,rotationDate,person});
  assert.equal(draft.subject,"FSO Suksan Salamander / crew change chopper manifest on 1 Dec'26 (leaving)");
  assert.equal(draft.body,[
    'Dear Khun Sample,',
    'The chopper manifest of crew change date on 1 Dec’26 is attached for your reference.',
    'The working onboard confirmation letter will be issued by FPSO Ventures.',
    'Please be guided.'
  ].join('\n\n'));
  draft.to='guest@example.org';
  const master=joiningTemplate(rotationDate,person,draft);
  assert.equal(master.to,'');
  const next=joiningDraft('2027-01-05',{name:'Next Guest'},master,template);
  assert.match(next.body,/Dear Khun Next,[\s\S]*5 Jan’27/);
  await assert.rejects(exportRotationEmail(template,draft,{}),/Manifest/);
  const eml=await exportRotationEmail(template,draft,{manifest:new File(['%PDF-demo'],'manifest.pdf')});
  assert.match(eml,/To: guest@example.org/);
});

test('shared FVSB Cc preserves service contacts and avoids duplicate addresses across templates',()=>{
  const shared='a@example.org; b@example.org; c@example.org; d@example.org; e@example.org';
  assert.equal(withDefaultCc(shared),shared);
  const merged=withDefaultCc(shared,'Admin <B@example.org>; hotel@example.org, A@example.org');
  assert.equal(merged,shared+'; hotel@example.org');
  assert.equal(withDefaultCc(shared,merged),merged);
  assert.equal(withDefaultCc('',merged),merged);
});

test('Medical composes a single HI appointment with Thai dates and three PDF slots',async()=>{
  const {medicalHtml,medicalFiles,outlookWebDraft}=await import('../lib/fvsb-mail.mjs');
  const profile={to:'a@example.org;b@example.org;c@example.org;d@example.org;e@example.org',cc:'f@example.org;g@example.org;h@example.org',ar:'TEST-AR',company:'Test',invoice:['Test address']};
  const create=(kor5,program)=>composeRotationEmail({template:'medical',mailSettings:{mailTemplates:[{template:'medical',body:JSON.stringify(profile)}]},person:{name:'Mr. Test Crew'},
    flight:{date:'2027-01-12',time:'13:00',details:{kor5,program}}});
  const d=create('yes','Medco 2 ≥ 40 years');
  assert.equal(d.subject,'FPSO Ventures Sdn Bhd // นัดตรวจสุขภาพประจำปี_Mr. Test Crew วันที่ 12 มกราคม 2570 // RESEND - might be duplicated');
  assert.match(d.body,/Tue 12 Jan’70 @ 1300 hrs\./);
  assert.match(d.body,/คร 5/);
  assert.doesNotMatch(create('no','Medco 1 < 40 years').body,/คร 5/);
  const web=outlookWebDraft('medical',d);
  assert.equal(web.fields.to.split(';').length,5);
  assert.equal(web.fields.cc.split(';').length,3);
  assert.ok(web.paste);
  assert.doesNotMatch(medicalHtml('<img onerror=x>'),/<img/);
  const files=Object.fromEntries(Object.keys(medicalFiles).map(key=>[key,new File(['%PDF-1.4'],key+'.pdf')]));
  const eml=await exportRotationEmail('medical',d,files);
  assert.equal(eml.match(/Content-Disposition: attachment/g).length,3);
  const html=Buffer.from(eml.split('text/html;')[1].split('\r\n\r\n')[1].split('\r\n--')[0],'base64').toString();
  assert.match(html,/<table /);
  assert.match(html,/MEDCO 2 &gt; 40 years/);
  assert.match(html,/TEST-AR/);
  assert.match(html,/<strong>Name : Mr. Test Crew<\/strong>/);
});
