import test from 'node:test';
import {quoteChoices} from '../lib/fvsb-mail.mjs';
import {individualServices} from '../lib/fvsb-service-flow.mjs';
import assert from 'node:assert/strict';
import {applyFvsb,customChecklist,defaultPolicy,documentAlert,emptyFvsb,flightPlan,flightWarnings,flowForRotation,hotelPolicy,mealPolicy,readiness} from '../lib/fvsb-model.mjs';

const travel='2026-12-15';
import {flightOptionsFromText} from '../lib/fvsb-service-flow.mjs';
import {quoteBody} from '../lib/fvsb-mail.mjs';
test('round flight alternatives retain their own days, routes and task states',()=>{
  const w=workspace(),rotationId=w.round();
  const movementId=w.save('movement',{rotationId,personId:w.person('Demo Crew'),direction:'Outbound',services:['Flight']});
  const before=structuredClone(w.state.tasks);
  const text='TUE 15 DEC FD3520 DMK BFV 1500 1600 // WED 16 DEC FD3522 DMK BFV 0655 0800';
  const options=flightOptionsFromText(text,travel).map(o=>({...o,selected:true}));
  const save=options=>w.save('flight-options',{rotationId,movementId,options});
  save(options);
  const body=()=>quoteBody(quoteChoices(w.state,rotationId,movementId));
  assert.ok(body().includes(text));
  assert.deepEqual(w.state.tasks,before);
  assert.throws(()=>save([...options,...options]));
  assert.throws(()=>save([{...options[0],line:'FD3520 DMK BFV 2500 1600'}]));
  save([{...options[0],selected:false},options[1]]);
  assert.ok(!body().includes('FD3520'));
  assert.ok(body().includes('WED 16 DEC FD3522'));
  assert.deepEqual(flightOptionsFromText('WED 16 DEC FD3522 DMK BFV 0655 0800 // invalid',travel),[]);
  assert.equal(flightOptionsFromText('MON 04 JAN VZ207 UTH BKK 1200 1315',travel)[0].date,'2027-01-04');
});
test('HI travel home skips only the selected passenger flight and can be undone',()=>{
  const w=workspace(),rotationId=w.round();
  const input={rotationId,personId:w.person('Returning'),direction:'Outbound',services:['Flight','Hotel','Transportation']};
  const id=w.save('movement',input);
  const other=w.save('movement',{...input,personId:w.person('Other')});
  w.save('generate',{rotationId});
  const tasks=()=>w.state.tasks.filter(t=>t.movementId===id&&!t.withdrawn);
  const ticket=tasks().find(t=>t.key.endsWith('flight-step-ticket')).id;
  w.save('movement',{...input,id,flightMode:'none'});
  assert.equal(individualServices(w.state,{m:w.state.movements.find(m=>m.id===id)},()=>false)[0].mode,'none');
  assert.ok(!tasks().some(t=>t.service==='Flight'||t.workflow==='Flight'));
  w.save('movement',{...input,id,flightMode:'home'});
  assert.equal(w.state.movements.find(m=>m.id===id).flightMode,'home');
  assert.ok(!tasks().some(t=>t.service==='Flight'||t.workflow==='Flight'||t.dependencies.includes(ticket)));
  for(const service of ['Hotel','Transportation'])assert.ok(tasks().some(t=>t.service===service));
  assert.deepEqual(quoteChoices(w.state,rotationId,id).map(q=>q.movementId),[other]);
  w.save('movement',{...input,id,flightMode:''});
  assert.ok(tasks().some(t=>t.id===ticket));
  assert.equal(quoteChoices(w.state,rotationId,id).length,2);
  assert.throws(()=>w.save('movement',{...input,personId:w.person('Inbound'),direction:'Inbound',flightMode:'home'}));
});
test('HO meeting point is independent of overseas ticket booking',()=>{
  const w=workspace(),input={rotationId:w.round(),personId:w.person('Guest'),direction:'Inbound',services:['Flight','Transportation']};
  const id=w.save('movement',input);
  const read=()=>w.state.movements.find(m=>m.id===id);
  for(const agentMeeting of ['BKK','DMK','hotel','']){
    w.save('movement',{...input,id,flightMode:'agent',agentMeeting,agentFlight:'TG318'});
    assert.equal(read().agentMeeting,agentMeeting||undefined);
    assert.equal(read().agentFlight,'TG318');
  }
  assert.throws(()=>w.save('movement',{...input,id,flightMode:'agent',agentMeeting:'other'}));
  w.save('movement',{...input,id,flightMode:'agent',agentMeeting:'BKK'});
  w.save('movement',{...input,id,flightMode:'hotel'});
  assert.equal(read().agentMeeting,undefined);
  assert.throws(()=>w.save('movement',{...input,id,flightMode:'hotel',agentMeeting:'DMK'}));
});
test('agent flight details belong to one movement and can be edited or cleared',()=>{
  const w=workspace(),rotationId=w.round();
  const input={rotationId,personId:w.person('Sample Agent'),direction:'Inbound',services:['Flight']};
  const id=w.save('movement',{...input,flightMode:'agent'});
  const read=()=>w.state.movements.find(m=>m.id===id).agentFlight;
  for(const agentFlight of ['TG318 BOM BKK','TG320 BOM BKK','']){
    w.save('movement',{...input,id,flightMode:'agent',agentFlight});
    w.save('generate',{rotationId});
    assert.equal(read(),agentFlight);
  }
  assert.throws(()=>w.save('movement',{...input,id,flightMode:'agent',agentFlight:'x'.repeat(1001)}));
  assert.throws(()=>w.save('movement',{...input,id,flightMode:'DMK',agentFlight:'invalid'}));
});
test('independent arrival is scoped to one HO, reversible and retains transport',()=>{
  const w=workspace(), rotationId=w.round(), personId=w.person('Example Arrival');
  const input={rotationId,personId,direction:'Inbound',services:['Flight','Transportation']};
  const id=w.save('movement',input);
  const other=w.save('movement',{...input,direction:'Outbound',personId:w.person('Other Crew')});
  w.save('generate',{rotationId});
  const tasks=()=>w.state.tasks.filter(t=>t.movementId===id&&!t.withdrawn);
  const ticket=tasks().find(t=>t.key.endsWith('Flight-ticket')).id;
  const send=()=>tasks().find(t=>t.key.endsWith('Final Check-send'));
  assert.throws(()=>w.save('movement',{...input,id,flightMode:'unknown'}));
  assert.throws(()=>w.save('movement',{...w.state.movements.find(m=>m.id===other),flightMode:'DMK'}));
  for(const flightMode of ['DMK','BKK','hotel','agent','none']){
    w.save('movement',{...input,id,flightMode});
    const m=w.state.movements.find(m=>m.id===id);
    assert.equal(individualServices(w.state,{m},()=>false)[0].mode,flightMode);
    assert.ok(tasks().some(t=>t.service==='Transportation'));
    assert.ok(!tasks().some(t=>t.workflow==='Flight'||t.service==='Flight'));
    assert.ok(!send().dependencies.includes(ticket));
    assert.deepEqual(quoteChoices(w.state,rotationId,id).map(q=>q.movementId),[other]);
  }
  w.save('movement',{...input,id,flightMode:''});
  assert.ok(tasks().some(t=>t.id===ticket));
  assert.ok(send().dependencies.includes(ticket));
  assert.equal(quoteChoices(w.state,rotationId,id).length,2);
});
const alternate='2026-12-18';
const crewRow=(name,entries)=>({name,company:'FVSB',position:'Deck',slot:1,entries});
const schedule=(revision,people)=>({revision,source:'Development fixture.xlsx',months:['2026-12'],people});

function workspace() {
  let state=emptyFvsb(), sequence=0;
  const context={actor:'fixture-owner',now:'2026-12-10T03:00:00.000Z',id:()=>String(++sequence)};
  const simulate=(action,input,now=context.now)=>applyFvsb(state,{action,input},{...context,now});
  const save=(action,input)=>{
    const change=simulate(action,input);
    state=change.state;
    return change.result.id;
  };
  return {
    save,simulate,get state(){return state;},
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

test('Thai inbound crew gets the fourteen profile checks and requires files for ticket and manifest',()=>{
  const w=workspace(), rotationId=w.round(), personId=w.person('Sample Crew');
  w.save('contact',{name:'Sample Hotel Contact',workflowRole:'hotel'});
  const movementId=w.save('movement',{rotationId,personId,direction:'Inbound',services:['Flight','Hotel','Transportation']});
  w.save('intake',{rotationId,inbound:'2026-12-10',pic:'Sample PIC'});
  const profile=w.state.tasks.filter(task=>task.movementId===movementId && task.profileChecklist);
  assert.equal(profile.length,14);
  assert.equal(w.state.tasks.filter(task=>task.rotationId===rotationId && task.workflow==='Preparation' && !task.profileChecklist).length,10);
  assert(profile.some(task=>task.title.includes('Sample Hotel Contact') && task.title.includes('Kantary Hotel')));
  const requiredEvidence=profile.filter(task=>task.requiresAttachment);
  assert.deepEqual(requiredEvidence.map(task=>task.workflow),['Flight','Final Check']);
  for (const task of requiredEvidence) {
    assert.throws(()=>w.task(task.id,'Completed'),/Attach the required document/);
    assert.throws(()=>w.task(task.id,'Not Applicable'),/cannot be cancelled/);
    w.save('document',{personId,taskId:task.id,kind:'Personal',label:'Test fixture',file:true});
    w.task(task.id,'Completed');
    assert(!readiness(w.state,rotationId).pending.includes(task.id));
  }
  assert.equal(flightWarnings(w.state,w.state.rotations[0],'2026-12-10')[0].lateList,true);
  assert.doesNotThrow(()=>w.save('booking',{rotationId,movementId,type:'Flight',date:travel,status:'Confirmed'}));
  assert.equal(w.state.tasks.find(task=>task.id===profile.find(task=>task.bookingNumberRequired).id).status,'Confirmed');
  w.save('booking',{rotationId,movementId,type:'Hotel',date:travel,status:'Confirmed',details:{checkIn:'2026-12-14',checkOut:travel,payer:'MEDCO'}});
  assert.equal(w.state.tasks.find(task=>task.id===profile.find(task=>task.bookingType==='Hotel').id).status,'Confirmed');
});

test('profile travel exceptions and internal hotel, meal and expiry policies remain configurable',()=>{
  const w=workspace(), rotationId=w.round(), personId=w.person('Sample Crew');
  const person=w.state.people.find(p=>p.id===personId);
  assert.throws(()=>w.save('person',{...person,offsignDelay:1}),/exception reason/);
  w.save('person',{...person,offsignDelay:1,offsignReason:'Internal test exception'});
  const outbound={direction:'Outbound',exceptions:{skipServices:[]}};
  const inbound={...outbound,direction:'Inbound'};
  const policy=w.state.policy;
  assert.equal(flightPlan(policy,travel,outbound,w.state.people[0]).travelDate,'2026-12-16');
  assert.equal(flightPlan(policy,travel,outbound,w.state.people[0]).departureAfter,'');
  assert.equal(flightPlan(policy,travel,outbound,w.state.people[0]).ticketBy,travel);
  assert.equal(mealPolicy(policy,outbound,person).limit,100000);
  assert.equal(mealPolicy(policy,outbound,{...person,nationality:'British'}).limit,null);
  assert.equal(hotelPolicy(policy,inbound,person).roomPayer,'MEDCO');
  assert.equal(hotelPolicy(policy,inbound,person).mealPayer,'GAC');
  assert.equal(documentAlert(policy,travel,'2026-12-16'),'Expired');
  assert.equal(documentAlert(policy,travel,'2026-12-10'),'Urgent');
  assert.equal(documentAlert(policy,travel,'2026-10-01'),'Follow up');
  const permit=w.save('document',{personId,kind:'Visa',issuedOn:'2024-02-29',label:'Fixture date'});
  assert.equal(w.state.documents.find(doc=>doc.id===permit).expiry,'2025-02-28');
});

test('emergency jobs and vessel renewals create independent checklists',()=>{
  const w=workspace();
  const id=w.save('emergency',{location:'Development location'});
  assert.equal(w.state.rotations.length,0);
  assert.equal(w.state.tasks.filter(task=>task.emergencyId===id && task.documentKind==='Medical').length,6);
  assert.throws(()=>w.save('emergency',{id,location:'Development location',status:'Resolved'}),/outcome/);
  const renewal=w.state.recurring.find(row=>row.year===2027);
  assert.equal(renewal.vesselId,'bualuang');
  assert.equal(w.state.tasks.filter(task=>task.recurringId===renewal.id).length,4);
  w.save('recurring-charge',{id:renewal.id,reference:'Fixture invoice',amount:2000});
  assert.equal(w.state.tasks.find(task=>task.key.endsWith(renewal.id+':invoice')).status,'Completed');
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
  assert.deepEqual(flightPlan(w.state.policy,travel,movement,{nationality:'Singaporean'}),{travelDate:'2026-12-16',departureAfter:'',confirmBy:'2026-12-09',ticketBy:travel,manifestBy:travel});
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

test('Travel Cue invoice received before ticket creates one planned flight, validates net and preserves finance details',()=>{
  const w=workspace(),rotationId=w.round(),personId=w.person('Sample Crew');
  const movementId=w.save('movement',{rotationId,personId,direction:'Inbound',services:['Flight']});
  const cue={bookingType:'Training',documentDate:'2026-12-08',passenger:'Sample Crew',flightDetails:'Demo flight',fare:320000,taxes:22400,credit:10000};
  const input={rotationId,movementId,reference:'DEMO-1',vendor:'Travel Cue',currency:'THB',status:'Pending',amount:332400,cue};
  assert.throws(()=>w.save('financial',{...input,amount:320000}),/total/);
  assert.equal(w.state.bookings.length,0);
  const id=w.save('financial',input);
  assert.equal(w.state.bookings[0].status,'Planned');
  const bookingId=w.state.bookings[0].id;
  assert.equal(w.state.financial[0].bookingId,bookingId);
  assert.throws(()=>w.save('financial',input),/existing flight/);
  w.save('financial',{...input,id,bookingId,cue:undefined,status:'Reconciled',remarks:'Checked'});
  assert.deepEqual(w.state.financial[0].cue,cue);
  assert.throws(()=>w.save('financial',{...input,id,bookingId,cue:undefined,amount:1}),/Travel Cue/);
  w.save('financial',{...input,id,bookingId,cue:{...cue,bookingType:'Crew change'}});
  assert.equal(w.state.financial[0].status,'Pending');
  assert.equal(w.state.financial.length,1);
});

test('flight quote drafts reject selections in another rotation and stale booking versions',()=>{
 const w=workspace(),rotationId=w.round(),personId=w.person('Demo Crew');
 const movementId=w.save('movement',{rotationId,personId,direction:'Inbound',services:['Flight']});
 const other=w.save('rotation',{date:alternate});
 const foreign=w.save('movement',{rotationId:other,personId,direction:'Outbound'});
 const input={rotationId,movementId,step:4,template:'flight-request',subject:'Test',body:'Test'};
 const save=quote=>w.save('email-draft',{...input,quoteRows:[quote]});
 const row={movementId,bookingId:'',version:0,option:'FD3523'};
 assert.throws(()=>save({...row,movementId:foreign}));
 save(row);
 assert.deepEqual(w.state.emailDrafts[0].quoteRows,[row]);
 const bookingId=w.save('booking',{rotationId,movementId,type:'Flight',date:travel,status:'Planned'});
 assert.throws(()=>save({...row,bookingId}));
 save({...row,bookingId,version:1});
});

test('saving an imported ticket links the booking and personal file to the same movement atomically',()=>{
 const w=workspace(),rotationId=w.round(),personId=w.person('Sample Crew');
 const movementId=w.save('movement',{rotationId,personId,direction:'Inbound',services:['Flight']});
 const other=w.save('movement',{rotationId,personId:w.person('Another Crew'),direction:'Outbound',services:['Flight']});
 w.save('generate',{rotationId});
 const task=w.state.tasks.find(t=>t.movementId===movementId&&t.workflow==='Flight'&&/-ticket$/.test(t.key));
 const input={taskId:task.id,personId,kind:'Personal',file:{name:'demo.pdf',data:'test'},label:'demo.pdf',
   ticketInvoice:{movementId,rotationId,vendor:'Travel Cue',reference:'INV-1',amount:11000,currency:'THB',status:'Pending',cue:{passenger:'Sample Crew',bookingType:'Crew change',flightDetails:'FD3523',documentDate:travel,fare:10000,taxes:1000,credit:0}}};
 assert.throws(()=>w.save('document',{...input,ticketInvoice:{...input.ticketInvoice,movementId:other}}));
 assert.throws(()=>w.save('document',{...input,kind:'Attachment'}));
 assert.equal(w.state.bookings.length,0);
 assert.equal(w.state.documents.length,0);
 const id=w.save('document',input);
 const file=w.state.documents.find(d=>d.id===id);
 assert.equal(file.bookingId,w.state.bookings[0].id);
 assert.equal(file.invoiceId,w.state.financial[0].id);
 assert.equal(w.state.financial[0].cue.flightDetails,'FD3523');
 assert.equal(file.file,true);
 assert.equal(file.personId,personId);
 // Exercise the next year's automatic renewal without mutating the ticket fixture.
 const removed=w.simulate('remove-invoice',{id:file.invoiceId},'2027-01-02T03:00:00.000Z').state;
 assert.equal(removed.recurring.filter(r=>r.service==='TrueVisions'&&r.year===2028&&r.id).length,1);
 assert.equal(removed.financial.length,0);
 assert.deepEqual(removed.bookings,w.state.bookings);
 assert.equal(removed.documents[0].id,id);
 assert.equal(removed.documents[0].file,true);
 assert.equal(removed.documents[0].invoiceId,undefined);
 const bills=structuredClone(w.state.financial);
 w.save('remove-ticket',{id});
 assert.deepEqual(w.state.financial,bills);
 assert.equal(w.state.bookings[0].id,file.bookingId);
});

test('hotel and transport invoices follow individual rows and preserve the provider',()=>{
 const w=workspace(),rotationId=w.round();
 const movementId=w.save('movement',{rotationId,personId:w.person('Demo Passenger'),direction:'Inbound',services:['Hotel','Transportation']});
 const add=(type,details)=>w.save('booking',{rotationId,movementId,type,details,date:travel,status:'Planned'});
 const hotel=add('Hotel',{checkIn:travel,checkOut:'2026-12-16'});
 const ride=add('Transportation',{provider:'Sub',pickup:'DMK',destination:'Hotel'});
 assert.equal(w.state.bookings.find(b=>b.id===ride).details.provider,'Sub');
 assert.throws(()=>add('Transportation',{provider:'Other'}));
 const invoice={rotationId,bookingId:hotel,serviceInvoice:true,documentDate:travel,reference:'H-100',currency:'THB',amount:12500,status:'Pending',vendor:'Demo'};
 const id=w.save('financial',invoice);
 assert.throws(()=>w.save('financial',{...invoice,id,bookingId:ride}));
 assert.throws(()=>w.save('financial',{...invoice,id,documentDate:''}));
 w.save('financial',{...invoice,bookingId:ride,reference:'T-200'});
 assert.equal(w.state.financial.length,2);
 assert.equal(w.state.financial[0].documentDate,travel);
});
test('manual hotel mail checkbox is counted once for a rotation without detailed steps',()=>{
 const w=workspace(),rotationId=w.round();
 const movementId=w.save('movement',{rotationId,personId:w.person('Example Guest'),direction:'Outbound',services:['Hotel','Transportation']});
 const input={rotationId,movementId,serviceCheck:'HotelMail',title:'Send hotel email',status:'Completed',priority:'Normal'};
 w.save('task',input);
 assert.throws(()=>w.save('task',input));
 const s=individualServices(w.state,{m:w.state.movements[0]},t=>t.status==='Completed')[1];
 assert.equal(s.total,3);
 assert.equal(s.complete,1);
});

test('service invoice tax is included in the ledger total and cannot exceed it',()=>{
 const w=workspace(),rotationId=w.round();
 const movementId=w.save('movement',{rotationId,personId:w.person('Example Guest'),direction:'Inbound',services:['Hotel']});
 const bookingId=w.save('booking',{rotationId,movementId,type:'Hotel',date:travel,status:'Planned'});
 const row={rotationId,bookingId,vendor:'Demo',serviceInvoice:true,documentDate:travel,reference:'HT-2',status:'Pending',amount:40000,serviceTaxes:1450};
 const id=w.save('financial',row);
 assert.equal(w.state.financial[0].amount-w.state.financial[0].serviceTaxes,38550);
 for(const serviceTaxes of [-1,40001,1.2])assert.throws(()=>w.save('financial',{...row,id,serviceTaxes}));
 assert.throws(()=>w.save('financial',{...row,id,serviceInvoice:false,amount:30000}));
});
test('transport invoice creates the first planned ride atomically and reuses no other crew booking',()=>{
 const w=workspace(),rotationId=w.round();
 const movementId=w.save('movement',{rotationId,personId:w.person('Demo Rider'),direction:'Inbound',services:['Transportation']});
 const newRide={date:travel,time:'21:30',pickup:'DMK',destination:'Hotel',provider:'Sub'};
 const input={rotationId,movementId,newRide,vendor:'Demo',serviceInvoice:true,documentDate:travel,reference:'TR-001',status:'Pending',amount:10700,serviceTaxes:700};
 assert.throws(()=>w.save('financial',{...input,reference:''}));
 assert.throws(()=>w.save('financial',{...input,newRide:{...newRide,pickup:''}}));
 assert.equal(w.state.bookings.length,0);
 w.save('financial',input);
 const b=w.state.bookings[0];
 assert.equal(b.time,'21:30');
 assert.equal(b.details.provider,'Sub');
 assert.equal(b.status,'Planned');
 assert.equal(w.state.financial[0].bookingId,b.id);
 assert.throws(()=>w.save('financial',input));
 assert.equal(w.state.bookings.length,1);
});

test('invoice categories persist for hotel, transport and flight and reject unknown values',()=>{
 for(const type of ['Hotel','Transportation','Flight']){
  const w=workspace(),rotationId=w.round();
  const movementId=w.save('movement',{rotationId,personId:w.person('Demo Guest'),direction:'Inbound',services:[type]});
  const bookingId=w.save('booking',{rotationId,movementId,type,date:travel,status:'Planned'});
  const data={rotationId,bookingId,vendor:'Demo',reference:'TEST',status:'Pending',amount:500};
  const save=bookingType=>w.save('financial',{...data,...(type==='Flight'?
   {cue:{bookingType,passenger:'Demo',flightDetails:'Demo',documentDate:travel,fare:500,taxes:0,credit:0}}:
   {serviceInvoice:true,documentDate:travel,bookingType})});
  for(const category of ['Crew change','Training','Service Eng.','VISA']){
   data.id=save(category);
   const line=w.state.financial.find(f=>f.id===data.id);
   assert.equal((line.cue||line).bookingType,category);
  }
  assert.throws(()=>save('Other'),/booking type/i);
 }
});

import {kantaryMonths} from '../lib/fvsb-hotel.mjs';
test('Kantary recommends next planner month in the final seven days only',()=>{
 const schedule={months:['2026-12','2027-01'],archivedMonths:{'2026-11':{}}};
 const pick=(day,requested)=>kantaryMonths(schedule,'2026-12-29',day,requested);
 assert.equal(pick('2026-12-24').selected,'2026-12');
 assert.equal(pick('2026-12-25').selected,'2027-01');
 assert.equal(pick('2026-12-31','2026-12').selected,'2026-12');
 assert.equal(pick('2026-12-31').options['2027-01'],'January 2027');
 assert.equal(pick('2026-12-31','2026-11').selected,'2026-11');
 assert.equal(kantaryMonths({},'2026-12-29','2026-12-31').selected,'2026-12');
});
test('Kantary saves separate booking months for the same rotation',()=>{
 const w=workspace(),rotationId=w.round();
 w.state.schedule={months:['2026-12','2027-01']};
 const save=hotelMonth=>w.save('email-draft',{rotationId,step:4,template:'hotel-kantary',subject:'Kantary',body:'Draft',hotelMonth});
 save('2026-12');
 save('2027-01');
 save('2027-01');
 assert.deepEqual(w.state.emailDrafts.map(d=>d.hotelMonth),['2026-12','2027-01']);
 assert.throws(()=>save('2027-02'),/Invalid hotel month/);
 assert.throws(()=>save(''),/Invalid hotel month/);
});
test('HI no hotel keeps transport, other crew and restored hotel checks intact',()=>{
 const w=workspace(),rotationId=w.round();
 const input={rotationId,personId:w.person('Returning'),direction:'Outbound',services:['Flight','Hotel','Transportation']};
 const id=w.save('movement',input);
 const other=w.save('movement',{...input,personId:w.person('Other')});
 w.save('generate',{rotationId});
 const section=mid=>individualServices(w.state,{m:w.state.movements.find(m=>m.id===mid)},t=>t.status==='Completed')[1];
 const before=section(id).checks.map(t=>t?.id);
 assert.equal(before.length,3);
 w.save('movement',{...input,id,noHotel:true});
 assert.equal(section(id).total,1);
 assert.equal(section(id).checks[0].service,'Transportation');
 assert.equal(section(id).checks[0].id,before[2]);
 assert.equal(section(other).total,3);
 assert.ok(!w.state.tasks.some(t=>t.movementId===id&&!t.withdrawn&&(t.service==='Hotel'||t.key.includes(':hotel-step-'))));
 w.save('movement',{...input,id,noHotel:false});
 assert.deepEqual(section(id).checks.map(t=>t?.id),before);
 assert.throws(()=>w.save('movement',{...input,personId:w.person('Joining'),direction:'Inbound',noHotel:true}));
});
test('medical report expiry and HI appointment require separate inputs',()=>{
 const w=workspace(),rotationId=w.round(),personId=w.person('Test medical');
 const add=direction=>w.save('movement',{rotationId,personId,direction,services:['Medical']});
 const movementId=add('Outbound');
 const ho=w.save('movement',{rotationId,personId:w.person('Test HO'),direction:'Inbound',services:['Medical']});
 const appt={movementId,rotationId,type:'Medical',date:'2027-01-12',status:'Confirmed',details:{program:'Medco 2 ≥ 40 years',kor5:'no'}};
 assert.throws(()=>w.save('booking',{...appt,movementId:ho}));
 assert.throws(()=>w.save('booking',{...appt,details:{program:appt.details.program}}));
 assert.throws(()=>w.save('booking',{...appt,details:{kor5:'yes'}}));
 const id=w.save('booking',appt);
 assert.equal(w.state.bookings.find(b=>b.id===id).details.kor5,'no');
 assert.equal(w.state.documents.length,0);
 w.save('document',{kind:'Medical',personId,issuedOn:'2024-02-29',label:'test'});
 assert.equal(w.state.documents[0].expiry,'2025-02-28');
 assert.equal(w.state.tasks.filter(t=>t.key.startsWith('expiry:')&&!t.withdrawn).length,3);
});

import {ticketBooking,flightTickets} from '../lib/fvsb-service-flow.mjs';
test('one active ticket per passenger, replacement and removal preserve bookings and invoices',()=>{
 const w=workspace(),rotationId=w.round(),personId=w.person('Sample Crew');
 const movementId=w.save('movement',{rotationId,personId,direction:'Inbound',services:['Flight']});
 w.save('generate',{rotationId});
 const taskId=w.state.tasks.find(t=>t.movementId===movementId&&t.workflow==='Flight'&&/-ticket$/.test(t.key)).id;
 const ticketFields={flightNo:'FD3523',origin:'BFV',destination:'DMK',time:'08:30',arrivalTime:'09:25',date:'2026-12-14',pnr:'ABC123',travelCue:'12345'};
 const input={taskId,personId,kind:'Personal',file:{name:'demo.pdf'},label:'demo.pdf',ticketFields,attachTicket:true};
 const id=w.save('document',input);
 const current=()=>flightTickets(w.state.documents,taskId);
 assert.equal(current().length,1);
 const b=w.state.bookings[0];
 assert.equal(current()[0].bookingId,b.id);
 const filled=ticketBooking({...b,date:travel},current()[0].ticketFields);
 assert.equal(filled.date,ticketFields.date);
 assert.equal(filled.details.flightNo,'FD3523');
 assert.equal(filled.details.pnr,'ABC123');
 assert.equal(filled.details.travelCue,'12345');
 assert.equal(ticketBooking({...b,details:{pnr:'MANUAL'}},ticketFields).details.pnr,'MANUAL');
 w.state.documents.push({...current()[0],id:'legacy'});
 assert.equal(current().at(-1).id,'legacy');
 assert.throws(()=>w.save('remove-ticket',{id}));
 const other=w.save('document',{kind:'Personal',personId,file:{name:'other.pdf'},label:'other.pdf'});
 assert.throws(()=>w.save('remove-ticket',{id:other}));
 const next=w.save('document',input);
 assert.equal(current().length,1);
 assert.equal(w.state.bookings.length,1);
 w.save('remove-ticket',{id:next});
 assert.equal(current().length,0);
 assert.equal(w.state.documents[0].id,other);
 assert.deepEqual(w.state.bookings,[b]);
});

for(const type of ['Hotel','Transportation'])test(type+' invoice deletion only applies to pending invoices in open rotations',()=>{
 const w=workspace(),rotationId=w.round();
 const movementId=w.save('movement',{rotationId,personId:w.person('Demo'),direction:'Inbound',services:[type]});
 const bookingId=w.save('booking',{rotationId,movementId,type,date:travel,status:'Planned',details:type==='Hotel'?{}:{pickup:'A',destination:'B',seats:1,provider:'GAC'}});
 const id=w.save('financial',{rotationId,bookingId,vendor:'Demo',serviceInvoice:true,documentDate:travel,reference:'TEST',status:'Pending',amount:40000,serviceTaxes:1450});
 const r=w.state.rotations[0],phase=r.phase;
 r.phase='Closed';
 assert.throws(()=>w.save('remove-invoice',{id}));
 r.phase=phase;
 w.state.financial[0].status='Reconciled';
 assert.throws(()=>w.save('remove-invoice',{id}));
 w.state.financial[0].status='Pending';
 w.save('remove-invoice',{id});
 assert.equal(w.state.financial.length,0);
 assert.equal(w.state.bookings[0].id,bookingId);
 assert.throws(()=>w.save('remove-invoice',{id}));
});

test('checklist batches preserve dependencies and apply all changes or none',()=>{
 const w=workspace(),rotationId=w.round();
 const add=(title,dependencies=[])=>w.save('task',{rotationId,title,dependencies,priority:'Normal',status:'Not Started',pic:'Demo'});
 const a=add('First'),b=add('Second',[a]);
 const done=id=>({id,status:'Completed',pic:'ignored',dependencies:[]});
 const batch=changes=>w.save('checklist-save',{changes});
 const original=structuredClone(w.state.tasks);
 assert.throws(()=>batch([done(b),done(a)]));
 assert.throws(()=>batch([done(a),done('missing')]));
 assert.throws(()=>batch([done(a),done(a)]));
 assert.deepEqual(w.state.tasks,original);
 batch([done(a),done(b)]);
 const task=w.state.tasks.find(t=>t.id===b);
 assert.equal(task.status,'Completed');
 assert.equal(task.pic,'Demo');
 assert.deepEqual(task.dependencies,[a]);
 assert.ok(task.completion);
});
