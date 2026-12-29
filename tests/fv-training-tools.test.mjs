import test from 'node:test';
import assert from 'node:assert/strict';
import {costs,recommend,scheduleRows,importSessions} from '../lib/fv-training-tools.mjs';
import {readTrainingMail} from '../lib/fv-training-mail.mjs';
import {driveTools,copyCertificate} from '../lib/fv-training-drive.mjs';
test('cost totals in minor units and reference',()=>{
 const value={currency:'THB',items:[30005,300,600,2000],ref:' K-1 '};
 assert.equal(costs(value).total,32905);
 assert.equal(costs(value).ref,'K-1');
 assert.throws(()=>costs({...value,items:[-1,0,0,0]}));
 assert.throws(()=>costs({...value,currency:'other'}));
});
test('only available people due within 90 days of the selected course are offered',()=>{
 const person={id:'a',name:'Demo',days:{'2027-01-01':'HI'},months:['2027-01'],cells:{rig:'2027-01-30'}};
 const s={code:'rig',start:'2027-01-05',end:'2027-01-08',members:[]};
 const list=[person,{...person,id:'b',days:{...person.days,'2027-01-07':'HO'}},{...person,id:'c',cells:{rig:'2028-01-01'}},{...person,id:'d',cells:{rig:'required'}}];
 assert.deepEqual(recommend(list,s,[{...s,id:'other',members:['d']}],s.start).map(x=>x.id),['a']);
 assert.deepEqual(recommend(list,s,[],s.end),[]);
});
test('Excel rows and duplicate sessions',()=>{
 const rows=scheduleRows([['Course','Start Date','End Date','Provider'],['Course A','01/02/2027','02/02/2027','Demo'],['Course B','31/02/2027','','Demo']]);
 assert.equal(rows.length,1);
 const items=importSessions(rows,[],()=> '1');
 assert.equal(items[0].end,'2027-02-02');
 assert.equal(items[0].confirmed,false);
 assert.throws(()=>importSessions(rows,items,()=> '2'));
});
test('LS mail accepts single days and ranges without copying the signature',async()=>{
 const raw='Subject: LS Engineering\r\nContent-Type: text/plain\r\n\r\nAPI Qualified Rigger\r\n05-07 Jan 27\r\n09 Feb 27\r\nContact us';
 const {rows}=await readTrainingMail({name:'a.eml',data:Buffer.from(raw).toString('base64')});
 assert.deepEqual(rows.map(t=>[t.code,t.start,t.end]),[['rig','2027-01-05','2027-01-07'],['rig','2027-02-09','2027-02-09']]);
});
test('only an owner can configure Drive and missing configuration keeps the local file',async()=>{
 assert.equal((await driveTools({owner:false,input:{op:'driveStart'}})).status,403);
 assert.deepEqual(await copyCertificate({},null),{pending:true});
});
