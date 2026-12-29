import {costs,importSessions} from './fv-training-tools.mjs';
import {driveTools,driveState,copyCertificate} from './fv-training-drive.mjs';
import {randomUUID} from 'node:crypto';
import {json} from './harborflow.mjs';
import {trainingRecords} from './fv-training-store.mjs';
import {prepare,regular,planCrew,recordResult} from './fv-plan.mjs';

export async function trainingPlanner({sql,login,operation,input,workspaceRow,scope,seal,unseal,encryptionKey,finance=false,owner=false}){
 const training=await trainingRecords({sql,login,grant:operation,input:{action:'fvTraining'}});
 if(!training.ok)return training;
 const {editable,records,revision:trainingRevision}=await training.json();
 const resultWrite=input.action==='fvsb.saveTrainingResult';
 const tools=input.action==='fvsb.trainingTools';
 const write=tools||resultWrite||input.action==='fvsb.saveTrainingPlan';
 if(write&&!editable)return json({error:'Crew edit permission required'},403);
 await sql.query('CREATE TABLE IF NOT EXISTS fvsb_training_plans (workspace text PRIMARY KEY, plans jsonb NOT NULL, revision uuid NOT NULL, updated_by text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())');
 const [row]=await sql.query("SELECT plans,revision FROM fvsb_training_plans WHERE workspace='bualuang'");
 const {state,revision}=await workspaceRow(sql);
 const links=new Map();
 const crew=planCrew(state,records,JSON.parse(process.env.FVSB_TRAINING_NAME_PAIRS||'[]'),links);
 const saved=row?.plans||[];
 const plans=[...saved,...regular(JSON.parse(process.env.FVSB_LS_SESSIONS||'[]')).filter(s=>!saved.some(t=>s.id===t.id))];
 const drive={sql,login,input,seal,unseal,encryptionKey,owner,crew,saved};
 const visible=items=>finance?items:items.map(({cost,...item})=>item);
 const data={finance,owner,drive:await driveState(sql),trainingRevision,plans:visible(plans),crew,editable,scope,revision:row?.revision??null,plannerRevision:revision,source:state.schedule?.revision};
 if(input.action==='fvsb.trainingFile'){
  const id=input.id;
  if(!id||!saved.some(t=>Object.values(t.results||{}).some(r=>r.docId===id)))return json({error:'ไม่พบใบรับรอง'},404);
  const key=encryptionKey();
  if(!key)return json({error:'พื้นที่เก็บไฟล์ไม่พร้อม'},503);
  const [file]=await sql.query('SELECT mime,filename,sealed FROM fvsb_document_files WHERE document_id=$1',[id]);
  if(!file)return json({error:'ไม่พบไฟล์'},404);
  const bytes=unseal(file,id,key);
  await sql.query("INSERT INTO fvsb_events(id,actor,action,category,entity_id) VALUES($1,$2,'training.download','personal',$3)",[randomUUID(),login,id]);
  return new Response(bytes,{headers:{'Content-Type':file.mime,'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.filename),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }
 if(!write)return json(data);
 const stale=()=>json({error:'มีการแก้ไขตารางหรือบัญชีเปลี่ยน กรุณาโหลดใหม่'},409);
 if(!revision||input.scope!==scope||input.revision!==data.revision||input.plannerRevision!==revision)return stale();
 if(tools){
  if(input.op==='mail'){
   try{
    const {readTrainingMail}=await import('./fv-training-mail.mjs');
    return json(await readTrainingMail(input.file));
   }catch{return json({error:'อ่านเมลไม่ได้ โปรดใช้ไฟล์ Excel แยกหากมีหลายไฟล์'},400)}
  }
  if(input.op?.startsWith('drive'))return driveTools(drive);
  if(input.op!=='import')return json({error:'ไม่พบคำสั่ง'},400);
 }
 if(resultWrite){
  const session=saved.find(t=>t.id===input.sessionId);
  if(!session||!crew.some(p=>p.id===input.pid))return stale();
  const cert=input.status==='certified';
  if(cert&&(!trainingRevision||input.trainingRevision!==trainingRevision))return stale();
  const docId=cert?randomUUID():null;
  const key=cert&&encryptionKey();
  if(cert&&!key)return json({error:'พื้นที่เก็บไฟล์ไม่พร้อม'},503);
  let updated,file;
  try{
   const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date());
   updated=recordResult(session,input,links,day,docId);
   if(cert)file=seal(input.file,docId,key);
  }catch(e){return json({error:e.message},400)}
  const next=saved.map(t=>t.id===session.id?updated:t);
  const rev=randomUUID(),tr=cert?randomUUID():trainingRevision;
  const params=[JSON.stringify(next),rev,login,revision,row.revision,randomUUID(),session.id,JSON.stringify({personId:input.pid,status:input.status,docId})];
  if(cert)params.push(trainingRevision,JSON.stringify(records),tr,docId,file.mime,file.filename,file.sealed);
  const [ok]=await sql.query(`WITH locked AS (
    SELECT p.workspace FROM fvsb_training_plans p JOIN fvsb_workspaces w ON w.id=p.workspace
    ${cert?'JOIN operation_fv_training r ON r.login=$3 AND r.revision=$9':''}
    WHERE p.workspace='bualuang' AND w.revision=$4 AND p.revision=$5 FOR UPDATE OF p,w${cert?',r':''}
   ), changed AS (
    UPDATE fvsb_training_plans SET plans=$1::jsonb,revision=$2,updated_by=$3,updated_at=now()
    WHERE workspace IN (SELECT workspace FROM locked) RETURNING workspace
   ), logged AS (
    INSERT INTO fvsb_events(id,actor,action,category,entity_id,details)
    SELECT $6,$3,'training.result','personal',$7,$8::jsonb FROM changed
   )${cert?`, trained AS (
    UPDATE operation_fv_training SET records=$10::jsonb,revision=$11,updated_at=now()
    WHERE login=$3 AND EXISTS(SELECT 1 FROM changed)
   ), stored AS (
    INSERT INTO fvsb_document_files(document_id,mime,filename,sealed) SELECT $12,$13,$14,$15 FROM changed
   )`:''} SELECT workspace FROM changed`,params);
  if(!ok)return stale();
  if(cert)crew.find(p=>p.id===input.pid).cells[session.code]=input.expiry;
  let sync=null;
  if(cert){
   try{sync=await copyCertificate({...drive,saved:next},docId)}
   catch{sync={pending:true}}
  }
  return json({...data,sync,plans:visible(plans.map(t=>t.id===updated.id?updated:t)),revision:rev,trainingRevision:tr,selected:updated.id});
 }
 let session,next,added;
 try{
  if(tools){
   added=importSessions(input.rows,plans,randomUUID);
   session=added[0];next=[...saved,...added];
  }else{
   session=prepare(input.session,plans,crew,randomUUID());
   const original=plans.find(p=>p.id===session.id);
   const cost=finance&&input.session.cost?costs(input.session.cost):original?.cost;
   if(cost)session.cost=cost;
   next=[...saved.filter(s=>s.id!==session.id),session];
  }
 }catch(e){return json({error:e.message},400)}
 const args=[JSON.stringify(next),randomUUID(),login,revision];
 const [updated]=row?
  await sql.query("UPDATE fvsb_training_plans SET plans=$1::jsonb, revision=$2, updated_by=$3,updated_at=now() WHERE workspace='bualuang' AND revision=$5 AND EXISTS(SELECT 1 FROM fvsb_workspaces WHERE id='bualuang' AND revision=$4) RETURNING revision",[...args,row.revision]):
  await sql.query("INSERT INTO fvsb_training_plans(workspace,plans,revision,updated_by) SELECT 'bualuang',$1::jsonb,$2::uuid,$3 FROM fvsb_workspaces WHERE id='bualuang' AND revision=$4 ON CONFLICT DO NOTHING RETURNING revision",args);
 if(!updated)return stale();
 return json({...data,plans:visible(added?[...plans,...added]:[...plans.filter(s=>s.id!==session.id),session]),revision:updated.revision,selected:session.id});
}
