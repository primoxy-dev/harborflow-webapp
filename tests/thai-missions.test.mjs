import test from 'node:test';import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const m=await import('../lib/thai-missions.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND')return {};throw e;});
const mission={id:'demo',kind:'embassy',name:'Royal Thai Embassy, DEMO',address:'DEMO ADDRESS',phone:'DEMO PHONE',fax:'',emails:{general:['general@example.test'],visa:['visa@example.test']},sourceUrl:'https://demo.thaiembassy.org/contact',verifiedAt:'2026-10-13',status:'verified'};
test('mission contact lines follow the document order and omit missing fax',()=>{
 assert.equal(typeof m.missionContactLines,'function');assert.deepEqual(m.missionContactLines(mission),['Royal Thai Embassy, DEMO','DEMO ADDRESS','Tel: DEMO PHONE','Email (general inquiries): general@example.test','Email (visa inquiries): visa@example.test']);
});
test('directory rejects duplicate IDs and unverified source metadata',()=>{
 assert.equal(typeof m.validateMissionDirectory,'function');assert.throws(()=>m.validateMissionDirectory([mission,mission]));assert.throws(()=>m.validateMissionDirectory([{...mission,verifiedAt:''}]));assert.throws(()=>m.validateMissionDirectory([{...mission,sourceUrl:'https://example.test'}]));
});
test('saved document addressee survives directory contact changes',()=>{
 assert.equal(typeof m.selectedMission,'function');const saved={...mission,address:'SAVED ADDRESS'};
 assert.equal(m.selectedMission('demo',saved,[{...mission,address:'UPDATED ADDRESS'}]).address,'SAVED ADDRESS');assert.equal(m.selectedMission('demo',null,[mission]).name,mission.name);
 assert.equal(m.selectedMission(mission.name,saved,[mission]).address,'SAVED ADDRESS');
});
test('fill missing contacts leaves saved values and a different mission alone',()=>{
 const saved={...mission,address:'SAVED ADDRESS',phone:'',emails:{general:['saved@example.test'],visa:[]}};
 const latest={...mission,address:'NEW ADDRESS',phone:'NEW PHONE'};
 assert.equal(m.canFillMissionContacts(saved,latest),true);
 const filled=m.fillMissingMissionContacts(saved,latest);
 assert.equal(filled.address,'SAVED ADDRESS');
 assert.equal(filled.phone,'NEW PHONE');
 assert.deepEqual(filled.emails,{general:['saved@example.test'],visa:['visa@example.test']});
 assert.equal(saved.phone,'');
 assert.equal(m.canFillMissionContacts(filled,latest),false);
 assert.equal(m.fillMissingMissionContacts(saved,{...latest,id:'other'}),saved);
});
test('only HTTP contact links may be rendered from saved snapshots',()=>{
 assert.equal(m.missionSourceUrl('javascript:alert(1)'),'');
 assert.equal(m.missionSourceUrl('https://user:secret@example.test/'),'');
 assert.equal(m.missionSourceUrl(mission.sourceUrl),mission.sourceUrl);
});
test('every office in the official directory has a sourced address, phone and contact email',async()=>{
 const directory=m.validateMissionDirectory(JSON.parse(await readFile(new URL('../data/thai-missions.json',import.meta.url),'utf8')));
 assert.equal(directory.filter(row=>row.kind==='embassy').length,65);
 assert.equal(directory.filter(row=>row.kind==='consulate-general').length,29);
 for(const row of directory){
  assert.equal(row.status,'verified',row.name);
  assert.ok(row.address&&row.phone,row.name);
  const emails=[...row.emails.general,...row.emails.visa];
  assert.ok(emails.length,row.name);
  for(const email of emails)assert.match(email,/^[^\s@]+@[^\s@]+\.[^\s@]+$/,row.name);
 }
});
