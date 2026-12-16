import test from 'node:test';
import assert from 'node:assert/strict';
import {status,reconcile,validRecords,rosterPeople,rotationTraining} from '../lib/fv-certificates.mjs';
import {trainingRecords} from '../lib/fv-training-store.mjs';
const record={name:'Demo Lee',rank:'Oiler',department:'Engine',nation:'Thai',grade:'',cells:{gas:'2027-01-01',space:'issue:2026-01-01'}};
test('training alerts compare actual expiries to travel, never issue dates',()=>{
 const data={records:[{...record,cells:{...record.cells,boat:'2026-12-15',rig:'required',dg:'na',hda:'optional',basic:'2027-10-10'}}],people:[{name:'Lee Demo'}]};
 const result=rotationTraining(data,'Demo Lee','2026-12-16','2027-01-02');
 assert.deepEqual(result.alerts.map(x=>x.kind),['expired','before','required','issue']);
 assert.equal(result.items.at(-1).kind,'valid');
 assert.equal(rotationTraining(data,'Demo Lee','2026-12-16','2027-01-01').alerts[1].kind,'soon');
 assert.ok(rotationTraining(data,'Demo','2026-12-16','2027-01-02').message);
 data.people.push({name:'Demo Lee'});
 assert.match(rotationTraining(data,'Demo Lee','2026-12-16','2027-01-02').message,/ชื่อซ้ำ/);
});
test('alerts include days 0, 30 and 90 and separate issue dates',()=>{
 const today='2026-12-16';
 assert.deepEqual(['2026-12-15',today,'2027-01-15','2027-01-16','2027-03-16','2027-03-17','issue:2026-12-01','issue:2027-01-01',undefined,'na','required'].map(v=>status(v,today)),['expired','soon','soon','watch','watch','valid','issue','review','empty','na','required']);
});
test('crew roster resolves complete names, inherited ranks and duplicate names safely',()=>{
 const people=rosterPeople([['1','Other Crew','Medic'],['','Lee Demo','']]);
 const {rows}=reconcile([record],people);
 assert.equal(rows.length,2);
 assert.equal(rows[0].rank,'Medic');
 assert.equal(rows[0].name,'Lee Demo');
 assert.equal(reconcile([record],[...people,people[1]]).rows[0].matched,false);
 assert.equal(validRecords([record,{...record,name:'Lee Demo'}]),false);
 assert.equal(validRecords([{...record,cells:{gas:'2026-02-29'}}]),false);
 assert.equal(validRecords([{...record,cells:{invalid:'required'}}]),false);
});
test('training records are scoped by login and crew permissions, conflicting updates are rejected',async()=>{
 const sql={query:async(q,args)=>{
  if(q.startsWith('CREATE'))return [];
  assert.equal(args[0],'test-user');
  if(q.startsWith('INSERT'))return [{records:JSON.parse(args[1]),revision:args[2]}];
  if(q.includes('operation_crew_rosters'))return [{roster:{rows:[['','Demo Lee','Oiler','sensitive']]}}];
  return [];
 }};
 const call=(grant,input)=>trainingRecords({sql,login:'test-user',grant,input});
 const save={action:'saveFvTraining',records:[record],revision:null};
 const grant={role:'editor',crewView:true,crewEdit:true};
 assert.equal((await call({},save)).status,403);
 assert.equal((await call({...grant,crewEdit:false},save)).status,403);
 assert.equal((await call(grant,{...save,records:[{}]})).status,400);
 const result=await (await call(grant,save)).json();
 assert.deepEqual(result.people,[{name:'Demo Lee',rank:'Oiler'}]);
 assert.deepEqual(result.records,[record]);
 assert.equal((await call(grant,{...save,revision:result.revision})).status,409);
});
