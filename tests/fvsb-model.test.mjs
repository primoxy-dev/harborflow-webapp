import test from 'node:test';
import assert from 'node:assert/strict';
import {applyFvsb,customChecklist,defaultPolicy,emptyFvsb,flightPlan,flowForRotation,readiness} from '../lib/fvsb-model.mjs';

const travel='2026-12-15';
const alternate='2026-12-18';
const crewRow=(name,entries)=>({name,company:'FVSB',position:'Deck',slot:1,entries});
const schedule=(revision,people)=>({revision,source:'Development fixture.xlsx',months:['2026-12'],people});

function workspace() {
  let state=emptyFvsb(), sequence=0;
  const context={now:'2026-12-10T03:00:00.000Z',id:()=>String(++sequence)};
  const save=(action,input)=>{
    const change=applyFvsb(state,{action,input},context);
    state=change.state;
    return change.result.id;
  };
  return {
    save,get state(){return state;},
    person:(name,classification='Crew',nationality='Thai')=>save('person',{name,classification,nationality,company:'FVSB'}),
    round:()=>save('rotation',{date:travel}),
    task:(id,status,dependencies=[])=>save('task',{id,status,priority:'Normal',dependencies}),
    phase:(rotationId,phase)=>save('phase',{rotationId,phase})
  };
}

test('flow edits are scoped to one rotation and preserve the readiness decision',()=>{
  const w=workspace(), rotationId=w.round();
  const second=w.save('rotation',{date:alternate});
  const before=readiness(w.state,rotationId);
  w.save('flow',{rotationId,step:0,title:'Inspect customer workbook',note:'Check the revision date'});
  assert.equal(flowForRotation(w.state.rotations.find(r=>r.id===rotationId))[0].title,'Inspect customer workbook');
  assert.notEqual(flowForRotation(w.state.rotations.find(r=>r.id===second))[0].title,'Inspect customer workbook');
  assert.deepEqual(readiness(w.state,rotationId),before);
  assert.throws(()=>w.save('flow',{rotationId,step:9,title:'Invalid'}),/Invalid flow step/);
});

test('checklist edits keep task identity and cannot change mandatory tasks',()=>{
  const w=workspace(), rotationId=w.round(), personId=w.person('Sample Crew');
  w.save('movement',{rotationId,personId,direction:'Outbound'});
  const roster=w.state.tasks.find(task=>task.title.startsWith('Verify crew list'));
  const tracked=readiness(w.state,rotationId);
  w.save('checklist',{rotationId,entries:[{title:'Contact control room'}]});
  assert.deepEqual(readiness(w.state,rotationId),tracked);
  const [entry]=customChecklist(w.state,rotationId);
  w.task(entry.id,'Completed');
  w.save('checklist',{rotationId,entries:[{id:entry.id,title:'Contact dispatch'}]});
  const [saved]=customChecklist(w.state,rotationId);
  assert.equal(saved.title,'Contact dispatch');
  assert.equal(saved.status,'Completed');
  assert.throws(()=>w.save('checklist',{rotationId,entries:[{id:roster.id,title:'Dismiss crew check'}]}),/belong to this rotation/);
  w.task(roster.id,'Not Started',[entry.id]);
  assert.throws(()=>w.save('checklist',{rotationId,entries:[]}),/Remove this entry from task dependencies/);
  w.task(roster.id,'Not Started');
  w.save('checklist',{rotationId,entries:[]});
  assert.equal(customChecklist(w.state,rotationId).length,0);
  assert.equal(w.state.tasks.find(task=>task.id===entry.id).status,'Cancelled');
  assert.deepEqual(readiness(w.state,rotationId),tracked);
});

test('Excel cells and rotations share movements across revisions',()=>{
  const w=workspace();
  w.save('import',schedule('2026-12-10',[crewRow('Sample A',{[travel]:'HO'}),crewRow('Sample B',{[travel]:'HI'})]));
  const initial=w.state.rotations[0];
  const [a,b]=w.state.movements;
  assert.deepEqual([a.direction,b.direction],['Inbound','Outbound']);
  assert.equal(a.personId,w.state.schedule.people[0].personId);
  assert.equal(initial.date,travel);
  const booking=w.save('booking',{rotationId:initial.id,movementId:a.id,type:'Hotel',date:travel,status:'Planned'});
  const roster=w.state.tasks.find(t=>t.title.startsWith('Verify crew list'));
  w.task(roster.id,'Completed');
  w.save('import',schedule('2026-12-10',[crewRow('Sample A',{[travel]:'HO'}),crewRow('Sample B',{[travel]:'HI'})]));
  assert.equal(w.state.tasks.find(t=>t.id===roster.id).status,'Completed');
  w.save('import',schedule('2026-12-11',[crewRow('Sample A',{[alternate]:'HO'}),crewRow('Sample B',{[travel]:'HI'})]));
  assert.equal(w.state.rotations.find(r=>r.date===travel).id,initial.id);
  assert.equal(w.state.movements.find(m=>m.id===a.id).active,false);
  assert.equal(w.state.movements.find(m=>m.id===b.id).active,true);
  assert.equal(w.state.bookings.find(x=>x.id===booking).movementId,a.id);
  assert.equal(w.state.tasks.find(t=>t.id===roster.id).status,'Not Started');
  assert.equal(w.state.tasks.filter(t=>t.movementId===a.id).every(t=>t.withdrawn),true);
  assert.throws(()=>w.save('import',schedule('2026-12-09',[crewRow('Sample B',{[travel]:'HI'})])),/newer schedule/);
});

test('a shorter workbook preserves the earlier roster outside its covered months',()=>{
  const w=workspace(), historical='2026-11-24';
  w.save('import',{...schedule('2026-12-01',[crewRow('Sample A',{[historical]:'HI',[travel]:'HO'})]),months:['2026-11','2026-12']});
  const previous=w.state.rotations.find(r=>r.date===historical);
  w.save('import',schedule('2026-12-09',[crewRow('Sample B',{[alternate]:'HI'})]));
  const archived=w.state.schedule.archivedMonths['2026-11'];
  assert.equal(archived.revision,'2026-12-01');
  assert.deepEqual(archived.people[0].entries,{[historical]:'HI'});
  assert.equal(w.state.movements.find(m=>m.rotationId===previous.id).active,true);
  w.save('import',{...schedule('2026-12-12',[crewRow('Sample A',{[historical]:'HO'})]),months:['2026-11']});
  assert.equal(w.state.schedule.archivedMonths['2026-11'],undefined);
  assert.ok(w.state.schedule.archivedMonths['2026-12']);
});

test('readiness excludes optional tasks and requires applicable compliance evidence',()=>{
  const w=workspace(), personId=w.person('Sample Visitor','Visitor'), rotationId=w.round();
  w.save('movement',{rotationId,personId,direction:'Inbound'});
  const roster=w.state.tasks.find(t=>t.title.startsWith('Verify crew list'));
  const permit=w.state.tasks.find(t=>t.evidence==='Urgent Work Permit');
  const optional=w.save('task',{rotationId,title:'Optional note',status:'Not Started',priority:'Low'});
  w.task(roster.id,'Completed');
  w.phase(rotationId,'Planned');w.phase(rotationId,'Services');
  assert.throws(()=>w.phase(rotationId,'Ready'),/compliance/);
  assert.throws(()=>w.task(permit.id,'Not Applicable'),/cannot be cancelled/);
  assert.throws(()=>w.task(permit.id,'Completed'),/evidence/);
  w.save('document',{personId,kind:'Urgent Work Permit',expiry:'2026-12-14',label:'Expired fixture'});
  assert.throws(()=>w.task(permit.id,'Completed'),/evidence/);
  w.save('document',{personId,kind:'Urgent Work Permit',expiry:'2026-12-17',label:'Valid fixture'});
  w.task(permit.id,'Completed');
  assert.equal(w.state.tasks.find(t=>t.id===permit.id).completion,'2026-12-10T03:00:00.000Z');
  assert.equal(readiness(w.state,rotationId).pending.includes(optional),false);
  w.phase(rotationId,'Ready');
  w.task(permit.id,'Blocked');
  assert.equal(w.state.rotations[0].phase,'Services');
});

test('readiness follows dependencies that reopen and rejects cycles',()=>{
  const w=workspace(), personId=w.person('Sample SE','SE'), rotationId=w.round();
  w.save('movement',{rotationId,personId,direction:'Outbound'});
  const roster=w.state.tasks.find(t=>t.title.startsWith('Verify crew list'));
  const prerequisite=w.save('task',{rotationId,title:'Dependency',status:'Completed',priority:'Normal'});
  w.task(roster.id,'Completed',[prerequisite]);
  assert.equal(readiness(w.state,rotationId).ready,true);
  assert.throws(()=>w.task(prerequisite,'In Progress',[roster.id]),/acyclic/);
  w.task(prerequisite,'Blocked');
  assert.equal(readiness(w.state,rotationId).ready,false);
  w.task(prerequisite,'Cancelled');
  assert.equal(readiness(w.state,rotationId).ready,true);
});

test('internal nationality, renewal and flight policies remain configurable',()=>{
  const w=workspace(), personId=w.person('Sample Foreign','Crew','Singaporean'), rotationId=w.round();
  const movementId=w.save('movement',{rotationId,personId,direction:'Outbound',services:['Flight']});
  const visa=w.state.tasks.find(t=>t.evidence==='Visa');
  assert.equal(visa.compliance,true);
  w.save('document',{personId,kind:'Visa',expiry:'2027-08-31',label:'Fixture Visa'});
  assert.equal(w.state.tasks.find(t=>t.id===visa.id).withdrawn,true);
  const independent=w.state.tasks.find(t=>t.documentKind==='Visa');
  assert.equal(independent.due,'2027-04-30');
  w.save('policy',{...defaultPolicy,renewalMonths:3,foreignCrewDocuments:[],trueVisionsMonth:5});
  assert.equal(w.state.tasks.find(t=>t.id===independent.id).due,'2027-05-31');
  assert.equal(w.state.tasks.find(t=>t.evidence==='Work Permit').withdrawn,true);
  assert.deepEqual(w.state.recurring.map(row=>row.due),['2026-05-01','2027-05-01']);
  const movement=w.state.movements.find(m=>m.id===movementId);
  assert.deepEqual(flightPlan(w.state.policy,travel,movement,{nationality:'Singaporean'}),{travelDate:'2026-12-16',departureAfter:'',confirmBy:'2026-12-09'});
  assert.equal(flightPlan(w.state.policy,travel,movement,{nationality:'Thai'}).departureAfter,'15:00');
  assert.equal(flightPlan(w.state.policy,travel,{...movement,exceptions:{travelDate:alternate,departureAfter:'13:00'}},{nationality:'Thai'}).departureAfter,'13:00');
});

test('booking confirmation links to its checklist and numbering resets by year',()=>{
  const w=workspace(), personId=w.person('Sample Crew'), rotationId=w.round();
  const movementId=w.save('movement',{rotationId,personId,direction:'Outbound',services:['Flight','Training']});
  const values={rotationId,movementId,type:'Flight',date:travel,status:'Confirmed'};
  const first=w.save('booking',values);
  w.save('booking',{...values,status:'Planned'});
  w.save('booking',{...values,date:'2027-01-02',status:'Planned'});
  assert.deepEqual(w.state.bookings.map(b=>b.number),['2026-0001','2026-0002','2027-0001']);
  const flight=w.state.tasks.find(t=>t.service==='Flight');
  assert.equal(flight.status,'Confirmed');
  w.save('booking',{...values,id:first,status:'Cancelled'});
  assert.equal(w.state.tasks.find(t=>t.id===flight.id).status,'In Progress');
  assert.throws(()=>w.save('booking',{...values,type:'Training'}),/Komathi/);
  w.save('booking',{...values,type:'Training',reference:'Development ref',consolidated:true});
  assert.equal(w.state.tasks.find(t=>t.service==='Training').status,'Confirmed');
});

test('financial close requires reconciliation for each chargeable booking',()=>{
  const w=workspace(), personId=w.person('Sample SE','SE'), rotationId=w.round();
  w.save('movement',{rotationId,personId,direction:'Outbound'});
  const roster=w.state.tasks.find(t=>t.title.startsWith('Verify crew list'));
  w.task(roster.id,'Completed');
  for (const phase of ['Planned','Services','Ready','Executed','Reconciliation']) w.phase(rotationId,phase);
  const bookingId=w.save('booking',{rotationId,type:'Transportation',date:travel,status:'Completed',cost:25000});
  const entry={rotationId,vendor:'Sample Vendor',reference:'SAMPLE-01',amount:25000,status:'Reconciled'};
  const id=w.save('financial',entry);
  assert.throws(()=>w.phase(rotationId,'Closed'),/each chargeable booking/);
  w.save('financial',{...entry,id,bookingId});
  w.phase(rotationId,'Closed');
  assert.throws(()=>w.save('booking',{rotationId,type:'Hotel',date:travel,status:'Planned'}),/closed/);
});
