import test from 'node:test';
import assert from 'node:assert/strict';
import {hoChanges,planKantary} from '../lib/fvsb-kantary-plan.mjs';
import {drainKantary} from '../lib/fvsb-kantary-sync.mjs';
import {kantaryClient} from '../lib/fvsb-kantary-google.mjs';
const a='2027-01-05',b='2027-01-12',c='2027-02-02';
const day=d=>Date.parse(d)/86400000+25569;
const schedule=entries=>({months:['2027-01','2027-02'],people:[{personId:'x',name:'Example',company:'FVSB',entries}]});
const change=(removed,added)=>({name:'Example',oldName:'Example',company:'FVSB',removed,added});
const row=values=>({values:values.map(v=>({effectiveValue:typeof v==='number'?{numberValue:v}:{stringValue:v}}))});
const tab=(d=a,start=day(d)-1,title='JAN27')=>({properties:{title,sheetId:title==='JAN27'?1:2},data:[{rowData:[
  row(['No.','Name','Telephone','Company Name','Check-in','Check-out','Total night','Offshore Trip','Remark']),
  ...(d?[row([1,'Example','000','FVSB',start,day(d),1,day(d),'early check in'])]:[])
]}]});
const plan=(x,tabs=[tab()])=>planKantary({changes:[x],revision:'2026-12-24'},tabs);
test('only HO from the changed period is affected',()=>{
  const old=schedule({[a]:'HO',[b]:'HI',[c]:'HO'});
  const now=schedule({[a]:'HI',[b]:'HO',[c]:'HO'});
  const [diff]=hoChanges(old,now,'2026-12-24');
  assert.deepEqual(diff.removed,[a]);assert.deepEqual(diff.added,[b]);
  assert.equal(hoChanges(now,now,'2026-12-24').length,0);
  assert.equal(hoChanges(old,now,c).length,0);
  assert.deepEqual(hoChanges(old,now,a,{from:b})[0].removed,[]);
});
test('move updates dates and retains the original remark, retry is idempotent',()=>{
  const x=change([a],[b]),{requests}=plan(x);
  const update=requests.find(r=>r.updateCells?.start.columnIndex===1).updateCells;
  assert.deepEqual(update.rows[0].values.slice(-2).map(v=>v.userEnteredValue.numberValue),[day(b)-1,day(b)]);
  assert.match(JSON.stringify(requests),/early check in.*2027-01-05 → 2027-01-12/);
  assert.equal(requests.at(-1).repeatCell.range.endColumnIndex,9);
  assert.equal(plan(x,[tab(b)]).requests.length,0);
});
test('cross-month move keeps old history and creates the new stay',()=>{
  const {requests}=plan(change([a],[c]),[tab(),tab(null,0,'FEB27')]);
  assert.deepEqual(requests.filter(r=>r.repeatCell).map(r=>r.repeatCell.range.sheetId),[1,2]);
  assert.match(JSON.stringify(requests),/Cancelled/);
});
test('special stays and ambiguous dates are not overwritten',()=>{
  assert.equal(plan(change([a],[b]),[tab(a,day(a)-2)]).review,1);
  assert.equal(plan(change([a,b],[c])).requests.length,0);
  assert.equal(plan(change([],[a])).requests.length,0);
  assert.match(JSON.stringify(plan(change([a],[]))),/Cancelled/);
});
test('failed writes release lease and retain pending data',async()=>{
  const calls=[];
  const sql={query:async q=>{calls.push(q);return [{seq:1,payload:{changes:[change([a],[b])]}}]}};
  const result=await drainKantary(sql,async()=>({read:async()=>[tab()],write:async()=>{throw Error()}}));
  assert.equal(result.ok,false);assert.match(calls.at(-1),/lease_until=NULL/);
  assert.ok(!calls.some(q=>q.includes('DELETE')));
});
test('Google credentials are scoped to Sheets and destination is pinned',async()=>{
  const env={FVSB_KANTARY_SYNC:JSON.stringify({provider:'projects/1/locations/global/workloadIdentityPools/x/providers/y',account:'test@demo.iam.gserviceaccount.com',sheet:'example'})};
  const calls=[];
  const client=await kantaryClient(env,async(url,args)=>{
    calls.push([url,args]);return Response.json([{access_token:'mock'},{accessToken:'mock'},{properties:{title:'other'}}][calls.length-1]);
  },'test');
  await assert.rejects(client.read(['JAN27']),/unexpected file/);
  assert.deepEqual(JSON.parse(calls[1][1].body).scope,['https://www.googleapis.com/auth/spreadsheets']);
  assert.match(calls[2][0],/spreadsheets\/example\?/);
});
