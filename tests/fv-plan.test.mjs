import test from 'node:test';
import assert from 'node:assert/strict';
import {regular,prepare,planCrew,conflict,catalog,trainingHistory} from '../lib/fv-plan.mjs';
import {openPlanner} from '../fv-planner.mjs';
const row={personId:'a',name:'Test One',position:'Tester',entries:{'2027-01-28':'HI','2027-02-03':'HO','2027-02-04':2}};
const state={schedule:{months:['2027-02'],people:[row],archivedMonths:{'2027-01':{people:[row]}}},people:[],rotations:[],movements:[]};
const rec={name:'One Test',cells:{rig:'2027-02-01'}};
const crew=planCrew(state,[rec]);
test('approved aliases keep planner ID, name and original training data',()=>{
 const aliases=[['Test One','Test O.']];
 const records=[{name:'Test One',cells:{}},{name:'Test O.',cells:{height:'2029-08-15'}}];
 const before=structuredClone(records);
 const [p]=planCrew(state,records,aliases);
 assert.equal(p.id,'a');
 assert.equal(p.name,'Test One');
 assert.equal(p.cells.height,'2029-08-15');
 assert.deepEqual(before,records);
 assert.equal(planCrew(state,records.slice(1),aliases)[0].cells.height,'2029-08-15');
 assert.equal(planCrew(state,records.slice(1))[0].cells,undefined);
 records[0].cells.height='2029-01-01';
 assert.equal(planCrew(state,records,aliases)[0].cells,undefined);
});
test('one training record cannot belong to two planner IDs',()=>{
 const schedule={months:['2027-01'],people:[row,{...row,personId:'b',name:'Test O.'}]};
 const people=planCrew({...state,schedule},[{name:'Test O.',cells:{}}],[['Test One','Test O.']]);
 assert.ok(people.every(p=>!p.cells));
});
const s={provider:'LS Engineering',course:'Rigging',start:'2027-01-31',end:'2027-02-01',members:['a'],minimum:0,special:true};
test('unique record and cross-month leave',()=>{
 assert.deepEqual(crew[0].cells,rec.cells);
 assert.equal(planCrew(state,[rec,rec])[0].cells,undefined);
 assert.equal(conflict(crew[0],s,[]),'');
});
test('block transfers, onboard days, missing months and double booking',()=>{
 for(const d of ['2027-01-28','2027-02-03','2027-02-04','2027-03-01'])assert.ok(conflict(crew[0],{start:d,end:d},[]));
 assert.throws(()=>prepare(s,[{...s,id:'other'}],crew,'new'),/มีรอบ/);
 assert.throws(()=>prepare(s,[{...s,id:'other',course:'Other'}],crew,'new'),/ซ้อน/);
});
test('manual movements take priority',()=>{
 const [p]=planCrew({...state,rotations:[{id:'r',date:s.start}],policy:{hoDirection:'in'},movements:[{active:true,rotationId:'r',source:'manual',personId:'a',direction:'in'}]},[]);
 assert.equal(p.days[s.start],'HO');
 assert.ok(conflict(p,s,[]));
});
test('draft and confirmation enforce LS rules',()=>{
 assert.equal(prepare(s,[],crew,'x').minimum,5);
 assert.equal(prepare({...s,course:catalog[8][0]},[],crew,'x').minimum,3);
 assert.throws(()=>prepare({...s,confirmed:true},[],crew,'x'),/ขั้นต่ำ/);
 assert.equal(prepare({...s,special:false,confirmed:true},[],crew,'x').minimum,0);
 assert.throws(()=>prepare({...s,members:['a','a']},[],crew,'x'));
});
test('fixed provider dates are preserved',()=>{
 const plans=regular([[5,'2027-01-30',3]]);
 const edit=prepare({...plans[0],start:'2027-02-05',members:['a']},plans,crew,'x');
 assert.equal(edit.start,'2027-01-30');
 assert.equal(edit.end,'2027-02-01');
});
test('planner renders schedule and matching certificate',async t=>{
 const root={querySelector:()=>({})};
 global.document={getElementById:()=>true,createElement:()=>root};
 t.after(()=>delete global.document);
 t.mock.method(global,'fetch',async()=>Response.json({editable:true,plans:regular([[5,'2098-01-30',2]]),crew}));
 await openPlanner({replaceChildren(){}});
 assert.match(root.innerHTML,/Test One/);
 assert.match(root.innerHTML,/2027-02-01/);
 assert.match(root.innerHTML,/API Qualified Rigger/);
});

test('completion requires an elapsed session with crew and separates pending outcomes',()=>{
 const plan={...s,special:false,completed:true};
 assert.throws(()=>prepare(plan,[],crew,'id',s.start),/ยังไม่ถึง/);
 assert.throws(()=>prepare({...plan,members:[]},[],crew,'id',s.end),/ขั้นต่ำ/);
 const done=prepare(plan,[],crew,'id',s.end);
 assert.equal(done.completed,true);
 const pending={...done,completed:false,confirmed:true};
 const older={...done,end:s.start,start:s.start,special:true};
 const rows=trainingHistory([older,pending,done,{...pending,members:[]}],'2027-02-02');
 assert.deepEqual(rows.completed,[done,older]);
 assert.deepEqual(rows.pending,[pending]);
});
test('history displays the completed course, institute and participant',async t=>{
 const root={querySelector:()=>({})};
 global.document={getElementById:()=>true,createElement:()=>root};
 t.after(()=>delete global.document);
 const past={...s,id:'history-test',start:'2020-01-01',end:'2020-01-02',completed:true};
 t.mock.method(global,'fetch',async()=>Response.json({editable:false,plans:[past],crew}));
 await openPlanner({replaceChildren(){}});
 assert.match(root.innerHTML,/หลักสูตรที่ดำเนินการแล้ว · 1 รอบ/);
 assert.match(root.innerHTML,/historyhistory-test.*Rigging.*LS Engineering.*Test One/);
});
