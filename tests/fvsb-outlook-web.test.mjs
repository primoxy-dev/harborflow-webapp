import test from 'node:test';
import assert from 'node:assert/strict';
import {outlookWebDraft} from '../lib/fvsb-mail.mjs';

test('Outlook compose link encodes Unicode and email fields without disclosing Bcc',()=>{
  const draft={to:'Agent <first+crew@example.org>; two@example.org',cc:'Ops <ops@example.org>',bcc:'hidden@example.org',subject:'แผน A&B + 50% #1',body:'One\nTwo?&to=another@example.org'};
  const {url,paste}=outlookWebDraft('flight-request',draft);
  const link=new URL(url);
  assert.equal(link.origin,'https://outlook.office.com');
  assert.equal(link.pathname,'/mail/deeplink/compose');
  const message=new URL(link.searchParams.get('mailtouri'));
  assert.equal(message.protocol,'mailto:');
  assert.equal(decodeURIComponent(message.pathname),'first+crew@example.org,two@example.org');
  assert.equal(message.searchParams.get('cc'),'ops@example.org');
  assert.equal(message.searchParams.get('subject'),draft.subject);
  assert.equal(message.searchParams.get('body'),draft.body);
  assert.equal(paste,false);
  assert.ok(!url.includes('hidden'));
});
test('Rich, manifest and long drafts require paste instead of URL truncation',()=>{
  for(const [template,body] of [['hotel-kantary','Name\tPhone'],['ho-joining','Travel'],['crew-list','ต้น'.repeat(1000)],['followup','**bold**']]){
    const d=outlookWebDraft(template,{body,to:'demo@example.org'});
    assert.ok(d.paste);
    assert.equal(new URL(d.url).searchParams.has('body'),false);
  }
  const long=outlookWebDraft('followup',{to:'a@example.org;'.repeat(130),body:'hello'});
  assert.ok(long.manualHeaders&&long.paste);
  assert.equal(new URL(long.url).search,'');
  assert.throws(()=>outlookWebDraft('followup',{subject:'Bad\nHeader'}));
});

test('Multiple Cc addresses survive rich and long drafts, and no Cc keeps plain compose',()=>{
  for(const body of ['**formatted**','long'.repeat(700)]){
    const {url,paste}=outlookWebDraft('flight-request',{to:'ops@example.org',cc:'Name, First <one@example.org>; two+crew@example.org',body});
    const message=new URL(new URL(url).searchParams.get('mailtouri'));
    assert.equal(message.searchParams.get('cc'),'one@example.org,two+crew@example.org');
    assert.equal(message.searchParams.has('body'),false);
    assert.ok(paste);
  }
  const plain=new URL(outlookWebDraft('followup',{to:'ops@example.org',body:'OK'}).url);
  assert.equal(plain.searchParams.get('to'),'ops@example.org');
  assert.equal(plain.searchParams.has('mailtouri'),false);
});
