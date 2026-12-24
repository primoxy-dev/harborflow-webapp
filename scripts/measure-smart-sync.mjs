import {fvsbRoute} from '../lib/fvsb-api.mjs';
import {applyFvsb,emptyFvsb} from '../lib/fvsb-model.mjs';
import {randomUUID} from 'node:crypto';
import {batchMs} from '../lib/adaptive-sync.mjs';
let state=emptyFvsb();
const ctx={actor:'demo',id:randomUUID,now:'2026-12-03T00:00:00Z'};
function save(action,input){
  const r=applyFvsb(state,{action,input},ctx);
  state=r.state;
  return r.result.id;
}
const people=[];
const rounds=[1,4,8,11,15,18,22,25].map(n=>'2026-12-'+String(n).padStart(2,'0'));
for(const date of rounds){
  const rotationId=save('rotation',{date});
  for(let j=0;j<5;j++){
    const name='Demo Crew '+String(people.length+1).padStart(2,'0');
    const personId=save('person',{name,company:'FVSB',classification:'Crew',nationality:'Thai'});
    save('movement',{rotationId,personId,direction:j%2?'Outbound':'Inbound',services:['Flight','Hotel','Transportation']});
    people.push({name,company:'FVSB',position:'Demo',personId,entries:{[date]:j%2?'HI':'HO'}});
  }
}
state.schedule={months:['2026-12'],people};
const revision=randomUUID(),sql={query:async(q,args)=>{
  if(q.startsWith('SELECT revision'))return [{revision}];
  return [{state:args[1]===revision?null:state,revision}];
}};
const read=async params=>{
  const r=await fvsbRoute({sql,login:'demo',grant:{role:'owner'},input:{action:'fvsb.state',...params}});
  if(!r.ok)throw Error('fixture failed');
  const text=await r.text();
  return {size:Buffer.byteLength(text),...JSON.parse(text)};
};
const cal={month:'2026-12',today:'2026-12-01'};
const full=await read({}),first=await read(cal),again=await read({...cal,base:revision,scope:first.scope});
if(!again.unchanged||first.state.window.people.length!==40)throw Error('unexpected response');
function batches(windowMs){
  let count=0,end=-1;
  for(const time of [0,120,240])if(time>=end){count++;end=time+windowMs}
  return count;
}
console.table({fullWorkspaceBytes:full.size,plannerBytes:first.size,unchangedBytes:again.size,
  previousTenOpens:first.size*10,adaptiveTenOpens:first.size+9*again.size,
  previousBatches:batches(110),adaptiveBatches:batches(batchMs)});

const {rotationTimeline,calendarRows}=await import('../lib/fvsb-timeline.mjs');
const old=()=>state.rotations.flatMap(r=>rotationTimeline(state,r).rows.map(({m,ready})=>({m,ready})));
const current=()=>state.rotations.flatMap(calendarRows(state));
if(JSON.stringify(old())!==JSON.stringify(current()))throw Error('Readiness differs');
function median(fn){
  const samples=[];
  for(let i=0;i<31;i++){
    const start=performance.now();
    for(let j=0;j<20;j++)fn();
    samples.push((performance.now()-start)/20);
  }
  return samples.sort((a,b)=>a-b)[15];
}
for(let n=0;n<25;n++){old();current()}
const prior=median(old),optimized=median(current);
console.log({people:people.length,rounds:rounds.length,tasks:state.tasks.length,priorMs:prior,optimizedMs:optimized,speedup:prior/optimized});
