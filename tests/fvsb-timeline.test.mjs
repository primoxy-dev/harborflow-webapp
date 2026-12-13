import test from 'node:test';
import assert from 'node:assert/strict';
import {applyFvsb,emptyFvsb} from '../lib/fvsb-model.mjs';
import {rotationTimeline} from '../lib/fvsb-timeline.mjs';
import {composeRotationEmail} from '../lib/fvsb-mail.mjs';

function fixture() {
  let seq=0;
  const ctx={now:'2026-12-09T00:00:00Z',id:()=>String(++seq)};
  const date='2026-12-15';
  const s=applyFvsb(emptyFvsb(),{action:'import',input:{months:['2026-12'],revision:'2026-12-09',source:'fixture.xlsx',
    people:['HO','HI'].map((code,index)=>({slot:1,name:'Example '+index,company:'Demo',position:'Deck',entries:{[date]:code}}))}},ctx).state;
  return {s,r:s.rotations[0]};
}

test('timeline isolates shared checks from each active movement and honors direction policy',()=>{
  const {s,r}=fixture();
  s.policy.hoDirection='Outbound';
  s.policy.hiDirection='Inbound';
  const [first,second]=s.movements;
  for (const task of s.tasks.filter(t=>t.movementId===first.id)) {
    task.status='Completed';
    task.nationalityReview=false;
    task.compliance=false;
  }
  const data=rotationTimeline(s,r);
  assert.equal(data.groups.length,9);
  assert.equal(data.rows[0].ready,true);
  assert.equal(data.rows[0].code,'HI');
  assert.equal(data.rows[1].ready,false);
  assert.equal(data.shared.length,1);
  assert.equal(data.gate.ready,false);
  second.active=false;
  assert.equal(rotationTimeline(s,r).rows.length,1);
});

test('timeline reflects multiple bookings, outstanding evidence and individual follow-up',()=>{
  const {s,r}=fixture();
  const movementId=s.movements[0].id;
  const t=s.tasks.find(t=>t.movementId===movementId && t.service==='Flight');
  t.status='Confirmed';
  const flight=status=>({movementId,type:'Flight',status,rotationId:r.id});
  s.bookings.push(flight('Confirmed'),flight('Requested'));
  const row=()=>rotationTimeline(s,r).rows[0];
  assert.equal(row().services[0].waiting,true);
  s.bookings[1].status='Cancelled';
  assert.equal(row().services[0].label,'ยืนยันแล้ว');
  t.requiresAttachment=true;
  assert.equal(row().services[0].label,'รอ E-ticket');
  assert.ok(row().remaining.some(item=>item.id===t.id));
  for (const template of ['hotel','transfer','flight-request']) {
    const draft=composeRotationEmail({template,rotationDate:r.date,person:{name:'Example Crew'}});
    assert.match(draft.body,/Example Crew/);
    assert.doesNotMatch(draft.body,/Dear Example Crew/);
  }
});
