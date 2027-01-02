import test from 'node:test';
import assert from 'node:assert/strict';
import {regular,prepare,planCrew,conflict,catalog,trainingHistory,recordResult,outcome,relatedTraining,clashes} from '../lib/fv-plan.mjs';
import {openPlanner,calendarView} from '../fv-planner.mjs';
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

test('training results are individual and expiry changes only on verified certificate',()=>{
 const rows=structuredClone([rec]), links=new Map();
 planCrew(state,rows,[],links);
 const plan={...s,id:'one',code:'rig',members:['a','b']};
 const input={pid:'a',status:'certified',expiry:'2030-01-01',verified:true};
 const save=(body,session=plan)=>recordResult(session,body,links,s.end,'doc');
 assert.throws(()=>save({...input,verified:false}));
 assert.throws(()=>save({...input,pid:'c'}));
 assert.throws(()=>save({...input,expiry:'2027-01-01'}));
 assert.throws(()=>recordResult(plan,input,links,s.start,'doc'));
 assert.throws(()=>recordResult(plan,input,new Map(),s.end,'doc'));
 const first=save({pid:'b',status:'absent'});
 assert.equal(first.completed,false);
 assert.equal(outcome(first,'b'),'ไม่ได้เข้าอบรม');
 assert.equal(rows[0].cells.rig,rec.cells.rig);
 const next=save(input,first);
 assert.equal(rows[0].cells.rig,input.expiry);
 assert.equal(next.completed,true);
 assert.equal(outcome(next,'a'),'ได้รับใบรับรองแล้ว');
 assert.throws(()=>save(input,next));
 assert.throws(()=>prepare({...next,members:['a']},[next],crew,'new',s.end));
});
test('training stays between adjacent rotations and schedule changes flag affected members',()=>{
 const plan={...s,id:'one'};
 for(const [d,c] of [['2027-01-28','HI'],['2027-02-03','HO']])
  assert.deepEqual(relatedTraining([plan],crew[0],d,c),[plan]);
 assert.deepEqual(relatedTraining([plan],crew[0],'2027-03-01','HO'),[]);
 assert.deepEqual(clashes([plan],crew,s.start),[]);
 const changed=structuredClone(crew);
 changed[0].days[s.end]='HO';
 assert.equal(clashes([plan],changed,s.start)[0].reason,'วันขึ้นหรือลงเรือ');
 assert.deepEqual(clashes([{...plan,completed:true}],changed,s.start),[]);
 assert.deepEqual(clashes([plan],changed,'2027-02-02'),[]);
});
test('no record updates for failed or absent crew and result fields cannot be forged by plan save',()=>{
 const input={...s,special:false,code:'rig',id:'p'};
 const failed=recordResult(input,{pid:'a',status:'failed'},new Map(),s.end);
 assert.equal(outcome(failed,'a'),'ไม่ผ่าน');
 const fake={...input,results:{a:{docId:'bad'}}};
 assert.equal(prepare(fake,[input],crew,'new',s.end).results,undefined);
 assert.deepEqual(prepare(fake,[failed],crew,'new',s.end).results,failed.results);
});

test('calendar ties status and institute to each session, even on mixed dates',()=>{
 const d='2027-01-13';
 const rounds=['MOG Industry Training · Songkhla','MOG Industry Training · Laem Chabang','LS Engineering','Relyon Thailand'].map((provider,i)=>({provider,start:d,course:'<Test>',confirmed:i===1||i===2,completed:i===2,special:i===3}));
 const cal=calendarView(rounds),day=cal.day(d,true);
 assert.match(day,/>MOGIT<.*>MOGIT<.*>LS<.*>Relyon</);
 assert.equal(cal.tone(rounds[0]),cal.tone(rounds[1]));
 assert.equal(new Set(rounds.map(cal.tone)).size,3);
 assert.equal((day.match(/<svg/g)||[]).length,4);
 assert.match(day,/วางแผน.*ยืนยันแล้ว.*ดำเนินการแล้ว.*รอบพิเศษ/);
 assert.doesNotMatch(day,/<Test>/);
 assert.doesNotMatch(cal.day('2027-01-14',false),/<svg/);
 assert.equal(calendarView(rounds.slice(2)).tone(rounds[2]),cal.tone(rounds[2]));
});
test('invalid costs do not start saving or lock the editor',async t=>{
 let reported=false,reads=0;
 const invalid={closest:()=>({}),reportValidity(){reported=true}};
 const root={querySelector:q=>q==='.tp-cost input:invalid'?invalid:{}};
 global.document={getElementById:()=>true,createElement:()=>root};
 t.after(()=>delete global.document);
 t.mock.method(global,'fetch',async()=>{reads++;return Response.json({editable:true,plans:regular([[5,'2098-01-30',2]]),crew})});
 await openPlanner({replaceChildren(){}});
 await root.onclick({target:{closest:()=>({dataset:{do:'save'}})}});
 assert.equal(reported,true);
 assert.equal(reads,1);
});
