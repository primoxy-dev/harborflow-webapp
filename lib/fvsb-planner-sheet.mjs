import {sheetsClient} from './fvsb-kantary-google.mjs';
import {plannerWindow} from './fvsb-planning.mjs';

const marker='FVSB_PLANNER_2027_V1';
const cell=value=>value==null?{}:{userEnteredValue:typeof value==='number'?{numberValue:value}:{stringValue:String(value)}};

// Only publish roster columns and day codes. Never serialize a workspace to Google.
export function plannerRows({schedule,manual=[],hoDirection}) {
  if(!schedule?.months?.length)throw Error('No schedule');
  const rows=[];
  for(let n=1;n<=12;n++){
    const month='2027-'+String(n).padStart(2,'0');
    const {people,range,missing}=plannerWindow(schedule,month,month+'-01',true);
    if(missing.length)continue;
    if(people.length!==40||people.some(p=>!p.name?.trim()||!p.personId))throw Error('Incomplete roster');
    const revision=(schedule.archivedMonths?.[month]||schedule).revision;
    const data=people.map((p,i)=>{
      const days={...p.entries};
      for(const m of manual)if(m.personId===p.personId&&range.includes(m.date))
        days[m.date]=m.direction===hoDirection?'HO':'HI';
      return {values:[p.slot??i+1,p.name,p.company,p.position,...Array.from({length:31},(_,j)=>{
        const v=j<range.length?days[range[j]]:null;
        if(v==null||v==='HO'||v==='HI')return v;
        if(!/^\d{1,4}$/.test(String(v)))throw Error('Unexpected day');
        return Number(v);
      }),revision].map(cell)};
    });
    rows.push({startRowIndex:1+(n-1)*40,rows:data});
  }
  if(!rows.length)throw Error('No planner months for 2027');
  return rows;
}

export async function syncPlanner(sql,env=process.env,connect=sheetsClient,identity){
  if(!env.FVSB_PLANNER_SHEET)return;
  const config=JSON.parse(env.FVSB_KANTARY_SYNC);
  const client=await connect({...config,sheet:env.FVSB_PLANNER_SHEET},'FVSB Master Dashboard 2027 (ตัวอย่าง)',fetch,identity);
  const [tab]=await client.read(['PlannerData'],'A1:A1');
  if(tab?.data?.[0]?.rowData?.[0]?.values?.[0]?.formattedValue!==marker||tab.properties.gridProperties.rowCount<481)
    throw Error('Unexpected planner template');
  const sheetId=tab.properties.sheetId;
  // Read the latest committed plan, including active manual overrides for regular crew.
  const [plan]=await sql.query(`SELECT state->'schedule' AS schedule,
    state->'policy'->>'hoDirection' AS "hoDirection",
    (SELECT coalesce(jsonb_agg(jsonb_build_object('personId',m->>'personId','direction',m->>'direction','date',r->>'date')),'[]'::jsonb)
     FROM jsonb_array_elements(state->'movements') m JOIN jsonb_array_elements(state->'rotations') r
     ON m->>'rotationId'=r->>'id' WHERE m->>'active'='true' AND m->>'source'='manual') AS manual
    FROM fvsb_workspaces WHERE id='bualuang'`);
  const requests=plannerRows(plan).map(({startRowIndex,rows})=>({updateCells:{
    start:{sheetId,rowIndex:startRowIndex,columnIndex:0},rows,fields:'userEnteredValue'}}));
  requests.push({updateCells:{start:{sheetId,rowIndex:0,columnIndex:1},rows:[{values:[cell(new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok',dateStyle:'short',timeStyle:'short'}).format(new Date()))]}],fields:'userEnteredValue'}});
  await client.write(requests);
}
export async function tryPlanner(sql,identity){
  try{await syncPlanner(sql,process.env,sheetsClient,identity);}
  catch{console.warn('FVSB planner sync pending daily retry');}
}
