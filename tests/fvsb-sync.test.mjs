import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {changes,mergeChanges} from '../lib/fvsb-sync.mjs';
import {currentRow,databasePatch,plannerSnapshot} from '../lib/fvsb-snapshot.mjs';
import {fvsbRoute} from '../lib/fvsb-api.mjs';
import {emptyFvsb,applyFvsb} from '../lib/fvsb-model.mjs';

function fixture(){
  let state=emptyFvsb();
  const save=(action,input)=>{
    const next=applyFvsb(state,{action,input},{actor:'test',id:randomUUID,now:'2026-12-01T01:00:00Z'});
    state=next.state;
    return next.result.id;
  };
  const rotationId=save('rotation',{date:'2026-12-25'});
  const personId=save('person',{name:'Demo Crew',company:'FVSB',nationality:'Thai',classification:'Crew'});
  const movementId=save('movement',{rotationId,personId,direction:'Inbound',services:['Flight']});
  const id=save('task',{rotationId,title:'Verify',priority:'Normal',status:'Not Started',pic:'Demo'});
  state.schedule={months:['2026-12','2027-01'],people:[{personId,name:'Demo Crew',position:'Test',company:'FVSB',entries:{'2026-12-25':'HO','2027-01-30':8}}]};
  state.documents.push({category:'medical',label:'PRIVATE',kind:'Medical'});
  return {state,id,movementId};
}
test('planner contains day window and badges without raw invoice or medical rows',()=>{
  const {state,movementId}=fixture();
  const p=plannerSnapshot(state,'2026-12','2026-12-24',true);
  assert.equal(p.window.people[0].entries['2026-12-25'],'HO');
  assert.equal(p.window.people[0].entries['2027-01-30'],undefined);
  assert.ok(p.window.range.includes('2027-01-01'));
  assert.equal(p.summary[movementId].bills.length,3);
  assert.ok(!JSON.stringify(p).includes('PRIVATE'));
  assert.equal(p.financial,undefined);
  assert.equal(plannerSnapshot(state,'2026-12','2026-12-24',false).summary[movementId].bills,undefined);
});
test('revision checks reuse only a matching database snapshot',async()=>{
  let revision=randomUUID(),reads=0;
  const sql={query:async(q,args)=>{
    if(args[1]===revision){assert.match(q,/CASE WHEN revision/);return [{revision,state:null}];}
    return [{revision,state:{index:++reads}}];
  }};
  for(const n of [1,1,1])assert.equal((await currentRow(sql,'bualuang')).state.index,n);
  revision=randomUUID();
  assert.equal((await currentRow(sql,'bualuang')).state.index,2);
});
test('delta handles appends, removals, replacements and stale clients',()=>{
  const state={a:[1,2],b:[1],c:1},after={a:[0,2,3],b:[],d:false};
  const next={base:'a',scope:'test',patch:changes(state,after)};
  assert.deepEqual(mergeChanges({state,revision:'a',scope:'test'},next).state,after);
  assert.throws(()=>mergeChanges({state,revision:'x',scope:'test'},next));
  assert.throws(()=>mergeChanges({state,revision:'a',scope:'other'},next));
  assert.equal(databasePatch(state,after),null);
});
test('checklist saves only changed rows, propagates across clients, and rejects collisions',async()=>{
  const {state,id}=fixture();
  const initial=randomUUID();
  let revision=initial,writes=0;
  const sql={query:async(q,args)=>{
    if(q.startsWith('SELECT revision'))return [{revision}];
    if(q.startsWith('SELECT CASE'))return [{state:args[1]===revision?null:state,revision}];
    if(q.startsWith('SELECT state'))return [{state,revision}];
    if(q.startsWith('SELECT role'))return [{role:'viewer',medical:false}];
    assert.match(q,/jsonb_set/);
    assert.match(q,/AND revision=\$10/);
    assert.equal(args[9],revision);
    const payload=JSON.parse(args[2]);
    assert.ok(payload.edits.some(x=>x.key==='tasks'&&x.value.id===id));
    assert.ok(!args[2].includes('PRIVATE'));
    revision=args[1];writes++;
    return [{id:'bualuang'}];
  }};
  const call=(input,role='owner')=>fvsbRoute({sql,grant:{role},login:'demo',input});
  const start=await (await call({action:'fvsb.state'})).json();
  const poll={action:'fvsb.state',base:initial,scope:start.scope};
  assert.equal((await (await call(poll)).json()).unchanged,true);
  const save={action:'fvsb.command',scope:start.scope,delta:true,revision:initial,
    command:{action:'checklist-save',input:{changes:[{id,status:'Completed'}]}}};
  const value=await (await call(save)).json();
  assert.ok(value.patch,JSON.stringify(value.error));
  assert.equal(value.state,undefined);
  const client=mergeChanges(start,value);
  assert.equal(client.state.tasks.find(x=>x.id===id).status,'Completed');
  assert.deepEqual(mergeChanges(start,await (await call(poll)).json()).state,client.state);
  assert.equal((await call(save)).status,409);
  assert.equal(writes,1);
  const viewer=await (await call({...poll,base:revision},'viewer')).json();
  assert.deepEqual(viewer.state.documents,[]);
  assert.notEqual(viewer.scope,start.scope);
});
test('operations skips full data only for unchanged version and same access',async t=>{
  const previous=process.env.DATABASE_URL;
  process.env.DATABASE_URL='fixture-only';
  t.after(()=>{if(previous===undefined)delete process.env.DATABASE_URL;else process.env.DATABASE_URL=previous;});
  const {createOperationsRoute}=await import('../api/operations.mjs');
  let reads=0,jobs='first',role='owner';
  const sql={query:async q=>{
    if(q.includes('xmin'))return [{jobs,services:'same'}];
    reads++;
    return [];
  }};
  const route=createOperationsRoute({database:()=>sql,loginFromRequest:()=> 'demo',readPermission:async()=>({role})});
  const request=async(version='',action='state')=>{
    const res=await route(new Request('https://example.test/api/operations?action='+action+'&version='+version));
    assert.equal(res.status,200);
    return res.json();
  };
  const initial=await request();
  assert.ok(initial.version);
  assert.equal((await request(initial.version)).unchanged,true);
  assert.equal(reads,2);
  jobs='edit';
  const changed=await request(initial.version);
  assert.notEqual(changed.version,initial.version);
  role='viewer';
  const viewer=await request(changed.version);
  assert.notEqual(viewer.version,changed.version);
  const guest=await request(viewer.version,'publicState');
  assert.notEqual(guest.version,viewer.version);
  assert.equal((await request(guest.version,'publicState')).unchanged,true);
  assert.equal(reads,8);
});

test('compact calendar preserves all timeline gates including grounding and assigned flights',async()=>{
  const {calendarRows,rotationTimeline}=await import('../lib/fvsb-timeline.mjs');
  const {state}=fixture();
  const r=state.rotations[0],m=state.movements[0];
  const verify=()=>{
    const expected=rotationTimeline(state,r).rows.map(({m,ready})=>({m,ready}));
    assert.deepEqual(calendarRows(state)(r),expected);
    return expected[0]?.ready;
  };
  verify();
  state.tasks=[];
  assert.equal(verify(),true);
  for(const outcome of ['Standby','No-show']){m.outcome=outcome;assert.equal(verify(),false)}
  m.outcome='';
  r.flights=[{id:'flight'}];
  assert.equal(verify(),false);
  m.flightId='flight';
  assert.equal(verify(),true);
  m.active=false;
  assert.equal(verify(),undefined);
});

test('movement lookups use one scoped query and return only the requested result',async()=>{
  for(const medical of [false,true]){
    const calls=[];
    const sql={query:async(query,args)=>{
      calls.push(args);
      return [{name:'Demo Crew',others:[],entries:[medical?['Demo Crew','5','Jan','1987']:['Demo Crew','UTH']]}];
    }};
    const input={action:medical?'fvsb.medicalProgram':'fvsb.airport',id:'abc',entityId:'2027-01-05'};
    const call=crewView=>fvsbRoute({sql,login:'demo',grant:{role:'owner',crewView},input});
    assert.equal((await call(false)).status,403);
    assert.equal(calls.length,0);
    const res=await call(true);
    assert.equal(res.status,200);
    assert.deepEqual(calls,[['bualuang','abc','demo']]);
    const body=await res.json();
    if(medical){
      assert.deepEqual(Object.keys(body),['program']);
      assert.match(body.program,/^Medco 2/i);
    }else assert.deepEqual(body,{airport:'UTH'});
  }
});

test('airport lookup refuses ambiguous roster rows',async()=>{
  const sql={query:async()=>[{name:'Demo Crew',others:[],entries:[['Demo Crew','UTH'],['Demo Crew','KBV']]}]};
  const res=await fvsbRoute({sql,login:'demo',grant:{role:'owner',crewView:true},input:{action:'fvsb.airport',id:'abc'}});
  assert.equal(res.status,400);
});
