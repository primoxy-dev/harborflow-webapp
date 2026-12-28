import {plannerWindow} from './fvsb-planning.mjs';
import {plannerInvoices} from './fvsb-invoices.mjs';
import {calendarRows} from './fvsb-timeline.mjs';
import {changes} from './fvsb-sync.mjs';

// Two immutable revisions per warm function. Always check PostgreSQL before reuse.
// Filter for the current user on every request, including cache hits.
let snapshots=[];
export function remembered(sql,revision){
  if(!revision)return;
  return snapshots.find(x=>x.db===(process.env.DATABASE_URL||sql)&&x.revision===revision&&x.until>Date.now())?.state;
}
export function remember(sql,revision,state){
  if(!revision)return;
  const entry={db:process.env.DATABASE_URL||sql,revision,state,until:Date.now()+120000};
  snapshots=[entry,
    ...snapshots.filter(x=>x.revision!==revision&&x.until>Date.now())].slice(0,2);
  const cleanup=setTimeout(()=>{snapshots=snapshots.filter(x=>x.until>Date.now());},120001);
  cleanup.unref?.();
}
export async function currentRow(sql,workspace){
  const revision=snapshots.find(x=>x.db===(process.env.DATABASE_URL||sql)&&x.until>Date.now())?.revision;
  const cached=remembered(sql,revision);
  const [row]=cached?await sql.query(
    'SELECT CASE WHEN revision=$2::uuid THEN NULL ELSE state END AS state, revision FROM fvsb_workspaces WHERE id=$1',
    [workspace,revision]):await sql.query('SELECT state, revision FROM fvsb_workspaces WHERE id=$1',[workspace]);
  if(row?.state)remember(sql,row.revision,row.state);
  if(row && row.revision===revision && cached)return {revision,state:cached};
  return row;
}

// Keep the existing atomic revision guard, audit and outbox. Only server-generated
// paths are used; new elements are appended in ascending index order.
export function databasePatch(before,after){
  const {set,rows,drop}=changes(before,after);
  const edits=Object.entries(rows).flatMap(([key,items])=>items.map(([index,value])=>({key,index,value})));
  if(drop.length||edits.length>32)return null;
  let expression="(state || ($3::jsonb->'set'))";
  edits.forEach((_,i)=>{
    const item="($3::jsonb->'edits'->"+i+")";
    expression="jsonb_set("+expression+",ARRAY["+item+"->>'key',"+item+"->>'index'],"+item+"->'value',true)";
  });
  return {expression,payload:{set,edits}};
}

export function plannerSnapshot(state,month,today,finance){
  const {schedule,policy}=state;
  const window=schedule?plannerWindow(schedule,month,today,true,true):null;
  const days=new Set(window?.range);
  const rotations=state.rotations.filter(r=>days.has(r.date));
  const bills=finance?plannerInvoices(state):null;
  const movements=[],summary={},rows=calendarRows(state);
  for(const rotation of rotations){
    for(const {m,ready} of rows(rotation)){
      const {id,personId,rotationId,direction,active,executed,source}=m;
      movements.push({id,personId,rotationId,direction,active,executed,source});
      summary[id]={ready,bills:bills?.(m).map(({type,status})=>({type,status}))};
    }
  }
  const archived=schedule?.archivedMonths?.[month];
  const source=archived||schedule;
  return {month,today,window,summary,archived:!!archived,
    schedule:source?{source:source.source,revision:source.revision}:null,
    revisions:state.revisions?.filter(r=>!r.hoReview).slice(-1).map(({at})=>({at})),
    rotations:rotations.map(({id,date,phase})=>({id,date,phase})),movements,
    people:state.people.map(({id,name,company,position})=>({id,name,company,position})),
    policy:{hoDirection:policy.hoDirection,hiDirection:policy.hiDirection,receiveDays:policy.receiveDays}};
}
