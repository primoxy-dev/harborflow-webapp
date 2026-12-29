import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {retireHOChecks,applyFvsb,emptyFvsb} from '../lib/fvsb-model.mjs';
import {mergeRoster,duplicateHO,plannerUploadDue} from '../lib/fvsb-planning.mjs';
import {kantaryJob} from '../lib/fvsb-kantary-sync.mjs';
import {planKantary} from '../lib/fvsb-kantary-plan.mjs';
const ctx={actor:'test',now:'2027-01-04T01:00:00Z',id:randomUUID,enforceReview:true};
const first='2027-01-05',second='2027-01-08';
const row=(entries,name='Test Crew')=>({name,position:'Test',company:'FVSB',entries});
const both={[first]:'HO','2027-01-06':2,'2027-01-07':3,[second]:'HO','2027-01-09':2};
const file={mode:'partial',confirmed:true,revision:'2027-01-03',months:['2027-01'],from:'2027-01-01',to:'2027-01-31',source:'Test.xlsx',people:[row(both),row({[first]:'HO'},'Other Crew')]};
const save=(s,input,context=ctx)=>applyFvsb(s,{action:'import',input},context).state;
const prior=save(emptyFvsb(),file,{...ctx,now:'2027-01-03T01:00:00Z'});
const check={...file,hoReview:true,people:[]};
const find=(s,f)=>duplicateHO(s,mergeRoster(structuredClone(s),f,m=>{throw Error(m)}),ctx.now);
const move=(s,f)=>({...f,hoMoves:find(s,f).map(p=>p.key)});
test('existing duplicate goes to existing movement, preserves historical booking without extra checks',()=>{
 const s=structuredClone(prior);
 const [id]=s.people.map(p=>p.id);
 const [old,dst]=s.movements.filter(m=>m.personId===id);
 s.bookings.push({id:'booking',movementId:old.id,type:'Flight',status:'Confirmed',rotationId:old.rotationId});
 const input=move(s,check);
 const next=save(s,input);
 assert.deepEqual(next.schedule.people[0].entries,{[second]:'HO','2027-01-09':2});
 assert.deepEqual(next.schedule.people[1],s.schedule.people[1]);
 assert.deepEqual(next.bookings,s.bookings);
 assert.deepEqual(next.movements.filter(m=>m.active&&m.personId===id).map(m=>m.id),[dst.id]);
 assert.equal(next.tasks.filter(t=>t.key.startsWith('review:')).length,0);
 const legacy={key:'review:'+next.revisions.length+':'+old.id+':Flight',movementId:dst.id,mandatory:true,withdrawn:false};
 const sample={...next,tasks:[legacy,{...legacy,compliance:true},{...legacy,key:'manual:1'},{...legacy,key:'review:1:other:Hotel'}]};
 assert.deepEqual(retireHOChecks(sample).tasks.map(t=>t.withdrawn),[true,false,false,false]);
 assert.equal(legacy.withdrawn,false);
 assert.equal(plannerUploadDue(next.revisions,'2027-01-04'),true);
 assert.throws(()=>save(next,input));
 const job=kantaryJob(s,next,input,'2027-01-04');
 assert.deepEqual(job.changes[0].removed,[first]);
 assert.deepEqual(job.changes[0].added,[second]);
 const day=d=>Date.parse(d)/86400000+25569;
 const cells=values=>({values:values.map(v=>({effectiveValue:typeof v==='number'?{numberValue:v}:{stringValue:v}}))});
 const sheet={properties:{sheetId:1,title:'JAN27'},data:[{rowData:[
 cells(['No.','Name','Telephone','Company Name','Check-in','Check-out','Total night','Offshore Trip','Remark']),
 ...[first,second].map(d=>cells([1,'Test Crew','000','FVSB',day(d)-1,day(d),1,day(d),'note']))]}]};
 const {requests,review}=planKantary(job,[sheet]);
 assert.equal(review,0);
 assert.ok(requests.some(r=>r.repeatCell?.range.startRowIndex===1&&r.repeatCell.fields.includes('note')));
 assert.match(JSON.stringify(requests),/2027-01-05 → 2027-01-08/);
 assert.ok(!requests.some(r=>r.updateCells?.start.columnIndex===1));
});
test('partial import detects retained HO, supports keeping both and first import',()=>{
 const s=save(emptyFvsb(),{...file,people:[row({[first]:'HO'})]});
 const f={...file,people:[row({[second]:'HO'})]};
 assert.equal(find(s,f).length,1);
 assert.equal(save(s,f).movements.filter(m=>m.active).length,2);
 assert.equal(save(s,move(s,f)).movements.filter(m=>m.active).length,1);
 assert.equal(save(emptyFvsb(),move(emptyFvsb(),file)).schedule.people[0].entries[first],undefined);
});
test('HI separates rotations; closed, manual and stale moves cannot be applied',()=>{
 assert.equal(find(prior,{...file,people:[row({'2027-01-07':'HI'})]}).length,0);
 const locked=structuredClone(prior);locked.rotations[0].phase='Closed';
 assert.throws(()=>save(locked,move(prior,check)));
 const manual=structuredClone(prior);manual.movements[0].source='manual';
 assert.throws(()=>save(manual,move(prior,check)));
 assert.throws(()=>save(prior,{...move(prior,check),from:second}));
});
test('chain across adjacent months retains last HO and its count',()=>{
 const f={...file,months:['2027-01','2027-02'],to:'2027-02-28',people:[row({'2027-01-30':'HO','2027-01-31':'HO','2027-02-01':'HO','2027-02-02':2})]};
 const s=save(emptyFvsb(),f);
 const res=save(s,move(s,{...f,people:[],hoReview:true}));
 assert.deepEqual(res.schedule.people[0].entries,{'2027-02-01':'HO','2027-02-02':2});
 assert.equal(res.revisions.at(-1).hoMoves.length,2);
});

test('workbook blanks remove stale HO, HI and day counts only inside the selected range',()=>{
 const other=row({[first]:'HI'},'Other Crew');
 const prev=save(emptyFvsb(),{...file,people:[row(both),other]});
 const input={...file,mode:'full',from:first,to:'2027-01-07',people:[row({}),row({},other.name)]};
 const next=save(prev,input);
 const id=prev.people[0].id;
 assert.deepEqual(next.schedule.people[0].entries,{[second]:'HO','2027-01-09':2});
 assert.deepEqual(next.schedule.people[1].entries,{});
 assert.equal(next.schedule.changes['2027-01'][id][first],'HO');
 assert.deepEqual(next.movements.filter(m=>m.active).map(m=>m.rotationId),[next.rotations.find(r=>r.date===second).id]);
 const locked=structuredClone(prev);
 locked.rotations.find(r=>r.date===first).phase='Closed';
 assert.equal(save(locked,input).schedule.people[0].entries[first],'HO');
});
test('duplicate HO explicitly present in full workbook stays unchanged on upload',()=>{
 const next=save(prior,{...file,mode:'full'});
 assert.deepEqual(next.schedule.people[0].entries,both);
 assert.equal(next.movements.filter(m=>m.active).length,3);
});
