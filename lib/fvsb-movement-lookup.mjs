import {canPeople} from './operations.mjs';
import {defaultRoster,ensureRosterTable} from './operation-crew-details-store.mjs';

// Return only the fields used by the existing name matcher. Airport suggestions
// need the other names to reject ambiguous reversed names. DOB is HI-only.
export async function movementLookup(sql,workspace,login,operation,grant,input){
  const medical=input.action==='fvsb.medicalProgram';
  if(!['owner','coordinator'].includes(grant.role)||!grant.personal||!canPeople(operation,'crew')||
    (medical?!grant.medical:input.action!=='fvsb.airport'))throw Error('Access denied');
  const columns=medical?'c->>1,c->>3,c->>4,c->>5':'c->>1,c->>7';
  const query=`SELECT p->>'name' AS name,
    ${medical?'NULL':"array_remove(ARRAY(SELECT other->>'name' FROM jsonb_array_elements(w.state->'people') AS x(other) WHERE other->>'id'<>p->>'id'),NULL)"} AS others,
    (SELECT jsonb_agg(jsonb_build_array(${columns}))
     FROM operation_crew_rosters r CROSS JOIN LATERAL jsonb_array_elements(r.roster->'rows') AS z(c)
     WHERE r.login=$3) AS entries
    FROM fvsb_workspaces w
    CROSS JOIN LATERAL jsonb_array_elements(w.state->'movements') AS a(m)
    CROSS JOIN LATERAL jsonb_array_elements(w.state->'people') AS b(p)
    WHERE w.id=$1 AND m->>'id'=$2 AND m->'active'='true'::jsonb AND p->>'id'=m->>'personId'
    ${medical?"AND m->>'direction'=w.state->'policy'->>'hiDirection'":''}
    LIMIT 1`;
  const read=()=>sql.query(query,[workspace,input.id,login]);
  let rows;
  try{rows=await read();}
  catch(error){
    if(error.code!=='42P01')throw error;
    await ensureRosterTable(sql);
    rows=await read();
  }
  const row=rows[0];
  if(!row)return null;
  const person={name:row.name};
  const people=(row.others||[]).map(name=>({name}));
  const roster=row.entries?{rows:row.entries.map(([name,value,month,year])=>medical?
    ['',name,'',value,month,year]:['',name,'','','','','',value])}:defaultRoster(login,operation);
  return {person,people,roster};
}
