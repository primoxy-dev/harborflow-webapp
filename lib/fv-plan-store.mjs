import {randomUUID} from 'node:crypto';
import {json} from './harborflow.mjs';
import {trainingRecords} from './fv-training-store.mjs';
import {prepare,regular,planCrew} from './fv-plan.mjs';

export async function trainingPlanner({sql,login,operation,input,workspaceRow,scope}){
 const training=await trainingRecords({sql,login,grant:operation,input:{action:'fvTraining'}});
 if(!training.ok)return training;
 const {editable,records}=await training.json();
 const write=input.action==='fvsb.saveTrainingPlan';
 if(write&&!editable)return json({error:'Crew edit permission required'},403);
 await sql.query('CREATE TABLE IF NOT EXISTS fvsb_training_plans (workspace text PRIMARY KEY, plans jsonb NOT NULL, revision uuid NOT NULL, updated_by text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())');
 const [row]=await sql.query("SELECT plans,revision FROM fvsb_training_plans WHERE workspace='bualuang'");
 const {state,revision}=await workspaceRow(sql);
 const crew=planCrew(state,records,JSON.parse(process.env.FVSB_TRAINING_NAME_PAIRS||'[]'));
 const saved=row?.plans||[];
 const plans=[...saved,...regular(JSON.parse(process.env.FVSB_LS_SESSIONS||'[]')).filter(s=>!saved.some(t=>s.id===t.id))];
 const data={plans,crew,editable,scope,revision:row?.revision??null,plannerRevision:revision,source:state.schedule?.revision};
 if(!write)return json(data);
 const stale=()=>json({error:'มีการแก้ไขตารางหรือบัญชีเปลี่ยน กรุณาโหลดใหม่'},409);
 if(!revision||input.scope!==scope||input.revision!==data.revision||input.plannerRevision!==revision)return stale();
 let session;
 try{session=prepare(input.session,plans,crew,randomUUID())}catch(e){return json({error:e.message},400)}
 const next=[...saved.filter(s=>s.id!==session.id),session];
 const args=[JSON.stringify(next),randomUUID(),login,revision];
 const [updated]=row?
  await sql.query("UPDATE fvsb_training_plans SET plans=$1::jsonb, revision=$2, updated_by=$3,updated_at=now() WHERE workspace='bualuang' AND revision=$5 AND EXISTS(SELECT 1 FROM fvsb_workspaces WHERE id='bualuang' AND revision=$4) RETURNING revision",[...args,row.revision]):
  await sql.query("INSERT INTO fvsb_training_plans(workspace,plans,revision,updated_by) SELECT 'bualuang',$1::jsonb,$2::uuid,$3 FROM fvsb_workspaces WHERE id='bualuang' AND revision=$4 ON CONFLICT DO NOTHING RETURNING revision",args);
 if(!updated)return stale();
 return json({...data,plans:[...plans.filter(s=>s.id!==session.id),session],revision:updated.revision,selected:session.id});
}
