import test from 'node:test';
import assert from 'node:assert/strict';
import {outlookWebDraft} from '../lib/fvsb-mail.mjs';

test('Outlook compose link encodes Unicode and email fields without disclosing Bcc',()=>{
  const draft={to:'Agent <first+crew@example.org>; two@example.org',cc:'Ops <ops@example.org>',bcc:'hidden@example.org',subject:'แผน A&B + 50% #1',body:'One\nTwo?&to=another@example.org'};
  const {url,paste}=outlookWebDraft('flight-request',draft);
  const link=new URL(url);
  assert.equal(link.origin,'https://outlook.office.com');
  assert.equal(link.pathname,'/mail/deeplink/compose');
  assert.equal(link.searchParams.get('to'),'first+crew@example.org;two@example.org');
  assert.equal(link.searchParams.get('cc'),'ops@example.org');
  assert.equal(link.searchParams.get('subject'),draft.subject);
  assert.equal(link.searchParams.get('body'),draft.body);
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
