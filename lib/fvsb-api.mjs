import {syncHotelLedger} from './fvsb-hotel-ledger.mjs';
import {tryPlanner} from './fvsb-planner-sheet.mjs';
import {movementLookup} from './fvsb-movement-lookup.mjs';
import {changes} from './fvsb-sync.mjs';
import {currentRow,remember,remembered,databasePatch,plannerSnapshot} from './fvsb-snapshot.mjs';
import {createHash,createCipheriv,createDecipheriv,randomBytes,randomUUID} from 'node:crypto';
import {retireHOChecks,readinessForList,applyFvsb,emptyFvsb,FvsbError,syncDocumentRenewals} from './fvsb-model.mjs';
import {scanReports,expiryList,reviewedBatch} from './fvsb-report-import.mjs';
import {json,safeName} from './harborflow.mjs';
import {uuid,canPeople} from './operations.mjs';
import {crewDetailsRoute} from './operation-crew-details-store.mjs';
import {crewTelephone,airportMatch,isCrewManifest,manifestDirection,crewRecipient,rosterRow} from './fvsb-mail.mjs';
import {ageProgram} from './fvsb-medical.mjs';
import {affectedYears,syncMedical} from './fvsb-medical-drive.mjs';
import {kantaryJob,addPhones,drainKantary} from './fvsb-kantary-sync.mjs';
import {drainMedical,pendingMedical} from './fvsb-medical-sync.mjs';

const workspace='bualuang';
const fileLimit=2*1024*1024;
const categoryOf = kind => kind==='Medical' ? 'medical' :
  ['Visa','Work Permit','Urgent Work Permit','Personal'].includes(kind) ? 'personal' : 'general';
const permitted = (grant,category) => category==='general' || grant[category]===true;
const taskCategory = task => task?.service==='Medical'||task?.workflow==='Medical'?'medical':categoryOf(task?.documentKind);
const attachmentCategory = (kind,task) => {
  if (task?.service==='Medical' || task?.workflow==='Medical' || task?.documentKind==='Medical') return 'medical';
  if (task?.evidenceCategory==='personal') return 'personal';
  if (categoryOf(kind)!=='general') return categoryOf(kind);
  return categoryOf(task?.evidence || task?.documentKind);
};
const grantFor = async (sql,login,operation) => {
  if (operation.role==='owner') return {role:'owner',personal:true,medical:true,finance:true};
  const [grant]=await sql.query('SELECT role, personal, medical, finance FROM fvsb_grants WHERE login=$1',[login]);
  return grant || null;
};
const visible = (state,grant,login,operation) => {
  state=retireHOChecks(state);
  const ownMail=d=>(d.template!=='medical'||grant.medical)&&d.actor===login && (!d.isReply||grant.personal) && (!isCrewManifest(d.template)||grant.personal&&canPeople(operation,'crew'));
  // Preserve the result of restricted checks without disclosing task or document contents.
  const pending=new Set();
  if(!grant.personal||!grant.medical){
    const gates=readinessForList(state);
    for(const r of state.rotations)for(const id of gates(r.id).pending)pending.add(id);
  }
  const tasks=state.tasks.flatMap(t=>{
    if(permitted(grant,taskCategory(t)))return [t];
    if(!pending.has(t.id))return [];
    return [{id:t.id,key:'restricted:'+t.id,rotationId:t.rotationId,movementId:t.movementId,
      title:'Restricted requirement',mandatory:true,preparation:true,compliance:true,status:'Blocked',dependencies:[],restricted:true}];
  });
  let kantaryRecipients;
  if(['owner','coordinator'].includes(grant.role)&&process.env.HARBORFLOW_FVSB_KANTARY){
    try{
      const {to,cc}=JSON.parse(process.env.HARBORFLOW_FVSB_KANTARY);
      if(typeof to==='string'&&typeof cc==='string')kantaryRecipients={to,cc};
    }catch{}
  }
  function outboundHotel(key,raw){
    if(!['owner','coordinator'].includes(grant.role)||!raw)return;
    try{
      const {[key]:profile,billing}=JSON.parse(raw);
      if(profile?.to&&profile.cc&&billing?.company){
        if(!grant.personal||!canPeople(operation,'crew'))delete profile.guests;
        return {[key]:profile,billing};
      }
    }catch{}
  }
  const parkProfile=outboundHotel('park',process.env.HARBORFLOW_FVSB_PARK);
  const sindhornProfile=outboundHotel('sindhorn',process.env.HARBORFLOW_FVSB_SINDHORN);
  const westernProfile=outboundHotel('western',process.env.HARBORFLOW_FVSB_WESTERN);
  return {...state,kantaryRecipients,sindhornProfile,parkProfile,westernProfile,tasks,documents:state.documents.filter(d=>permitted(grant,d.category || categoryOf(d.kind))).map(({reportName,reportSource,reportScanned,...doc})=>doc),

  people:state.people.map(p=>grant.personal?p:(({phone,email,...profile})=>profile)(p)),
  financial:grant.finance ? state.financial : [],
  bookings:state.bookings.filter(b=>grant.medical || b.type!=='Medical'),
  quoteRecipients:['owner','coordinator'].includes(grant.role)?{
    to:process.env.HARBORFLOW_FVSB_QUOTE_TO||'',cc:process.env.HARBORFLOW_FVSB_QUOTE_CC||''
  }:null,
  defaultCc:['owner','coordinator'].includes(grant.role)?(process.env.HARBORFLOW_FVSB_DEFAULT_CC||''):'',
  hotelProfiles:['owner','coordinator'].includes(grant.role)?(state.hotelProfiles||[]).filter(d=>d.actor===login):[],
  mailTemplates:['owner','coordinator'].includes(grant.role)?(state.mailTemplates||[]).filter(ownMail):[],
  mailHistory:(state.mailHistory||[]).filter(d=>ownMail(d) && ['owner','coordinator'].includes(grant.role)),
  emergencies:grant.medical ? (state.emergencies || []) : [],
  emailDrafts:['owner','coordinator'].includes(grant.role) ? (state.emailDrafts || []).filter(ownMail) : [],
  recurring:grant.finance ? state.recurring : state.recurring.map(({invoice,...row})=>row)};
};
function encryptionKey() {
  const raw=process.env.HARBORFLOW_FVSB_DOCUMENT_KEY || '';
  if (!/^[A-Za-z0-9+/]{43}=$/.test(raw)) return null;
  const buffer=Buffer.from(raw,'base64');
  return buffer.length===32 ? buffer : null;
}
function seal(file,id,key) {
  if (!file || typeof file.data!=='string' || file.data.length>Math.ceil(fileLimit/3)*4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(file.data)) throw new FvsbError('Invalid or oversized attachment');
  const bytes=Buffer.from(file.data,'base64');
  if (!bytes.length || bytes.length>fileLimit) throw new FvsbError('Attachment exceeds the 2 MB limit');
  const mime=bytes.subarray(0,5).toString()==='%PDF-' ? 'application/pdf'
    : bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? 'image/png'
    : bytes.subarray(0,3).equals(Buffer.from([255,216,255])) ? 'image/jpeg' : '';
  if (!mime) throw new FvsbError('Only PDF, PNG and JPEG files can be stored');
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(id));
  const contents=Buffer.concat([cipher.update(bytes),cipher.final()]);
  const extension={'application/pdf':'pdf','image/png':'png','image/jpeg':'jpg'}[mime];
  return {mime,filename:safeName(String(file.name || 'document').replace(/\.[^.]+$/,''),90)+'.'+extension,
    sealed:Buffer.concat([iv,cipher.getAuthTag(),contents]).toString('base64')};
}
function unseal(record,id,key) {
  const sealed=Buffer.from(record.sealed,'base64');
  const decipher=createDecipheriv('aes-256-gcm',key,sealed.subarray(0,12));
  decipher.setAAD(Buffer.from(id));
  decipher.setAuthTag(sealed.subarray(12,28));
  return Buffer.concat([decipher.update(sealed.subarray(28)),decipher.final()]);
}
async function workspaceRow(sql) {
  const row=await currentRow(sql,workspace);
  return row ?? {state:emptyFvsb(),revision:null};
}
async function commit(sql,{state,revision,previous,actor,action,category,entity,file,taskEvents,kantary,medicalYears,removed}) {
  const base=remembered(sql,previous);
  const patch=base&&['checklist-save','booking','task'].includes(action)?databasePatch(base,state):null;
  const change=previous
    ? 'UPDATE fvsb_workspaces SET revision=$2,state='+(patch?.expression||'$3::jsonb')+',updated_at=now() WHERE id=$1 AND revision=$10::uuid RETURNING id'
    : 'INSERT INTO fvsb_workspaces(id,revision,state) VALUES($1,$2,$3::jsonb) ON CONFLICT(id) DO NOTHING RETURNING id';
  const args=[workspace,revision,JSON.stringify(patch?.payload||state),randomUUID(),actor,action,category,entity || null,JSON.stringify(taskEvents)];
  if (previous) args.push(previous);
  const index=args.length;
  const extra=file ? `, saved_file AS (
    INSERT INTO fvsb_document_files(document_id,mime,filename,sealed)
    SELECT $${index+1}::uuid,$${index+2},$${index+3},$${index+4} FROM changed)` : '';
  if (file) args.push(entity,file.mime,file.filename,file.sealed);
  const cleanup=removed?.length?`, deleted_tickets AS (
    DELETE FROM fvsb_document_files WHERE document_id=ANY($${args.push(removed)}::uuid[]) AND EXISTS (SELECT 1 FROM changed))`:'';
  const queue=kantary?`, queued AS (
    INSERT INTO fvsb_kantary_queue(revision,payload)
    SELECT $2::uuid,$${args.push(JSON.stringify(kantary))}::jsonb FROM changed)`:'';
  const appointments=medicalYears?.length?`, appointments AS (
    INSERT INTO fvsb_medical_sheet_queue(year,revision)
    SELECT y,$2::uuid FROM changed CROSS JOIN unnest($${args.push(medicalYears)}::text[]) AS t(y)
    ON CONFLICT(year) DO UPDATE SET revision=excluded.revision)`:'';
  const rows=await sql.query(`WITH changed AS (${change}), event AS (
    INSERT INTO fvsb_events(id,actor,action,category,entity_id)
    SELECT $4,$5,$6,$7,$8 FROM changed
  ), task_events AS (
    INSERT INTO fvsb_events(id,actor,action,category,entity_id,details)
    SELECT t.id,$5,'task.status',t.category,t.entity,t.details
    FROM changed CROSS JOIN jsonb_to_recordset($9::jsonb) AS t(id uuid,category text,entity text,details jsonb)
  )${extra}${cleanup}${queue}${appointments} SELECT id FROM changed`,args);
  if(rows.length)remember(sql,revision,JSON.parse(JSON.stringify(state)));
  return rows.length>0;
}
async function handleGrant(sql,login,input) {
  const target=String(input.login || '').trim().toLowerCase();
  if (!/^[a-z0-9-]{1,39}$/.test(target) || target===login || input.confirmLogin!==target ||
    !['viewer','coordinator','finance','revoke'].includes(input.role)) return json({error:'Confirm the exact named Operations user and role'},400);
  const [named]=await sql.query('SELECT login FROM operation_grants WHERE login=$1',[target]);
  if (!named && input.role!=='revoke') return json({error:'The account must have an existing Operations grant'},400);
  if (input.role==='revoke') {
    await sql.query(`WITH removed AS (DELETE FROM fvsb_grants WHERE login=$1 RETURNING login)
      INSERT INTO fvsb_events(id,actor,action,category,entity_id) SELECT $2,$3,'access.revoke','general',login FROM removed`,[target,randomUUID(),login]);
  } else {
    await sql.query(`WITH changed AS (
      INSERT INTO fvsb_grants(login,role,personal,medical,finance) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(login) DO UPDATE SET role=excluded.role,personal=excluded.personal,medical=excluded.medical,finance=excluded.finance RETURNING login
    ) INSERT INTO fvsb_events(id,actor,action,category,entity_id) SELECT $6,$7,'access.grant','general',login FROM changed`,
    [target,input.role,input.personal===true,input.medical===true,input.role==='finance'||input.finance===true,randomUUID(),login]);
  }
  return json({saved:true});
}
export async function fvsbRoute({sql,login,grant:operation,input,scheduled=false}) {
  try {
    const grant=await grantFor(sql,login,operation);
    if (!grant) return json({error:'A named FVSB role is required'},403);
    const scope=createHash('sha256').update(JSON.stringify([login,operation,grant])).digest('hex');
    if(input.action==='fvsb.command'&&input.scope&&input.scope!==scope)
      return json({error:'สิทธิ์หรือบัญชีเปลี่ยนแล้ว กรุณาโหลดใหม่'},409);
    const project=state=>input.month&&/^20[0-9]{2}-(0[1-9]|1[012])$/.test(input.month)&&/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(input.today)
      ?plannerSnapshot(visible(state,grant,login,operation),input.month,input.today,grant.finance)
      :visible(state,grant,login,operation);
    if(scheduled)await syncHotelLedger(sql,commit,true);
    const canJoin=['owner','coordinator'].includes(grant.role)&&grant.personal&&canPeople(operation,'crew');
    if(['fvsb.trainingPlan','fvsb.saveTrainingPlan','fvsb.saveTrainingResult','fvsb.trainingFile','fvsb.trainingTools'].includes(input.action)){
      if(!canJoin)return json({error:'ต้องมีสิทธิ์ FVSB และ Crew’s details'},403);
      const {trainingPlanner}=await import('./fv-plan-store.mjs');
      return await trainingPlanner({sql,login,operation,input,workspaceRow,scope,seal,unseal,encryptionKey,finance:grant.finance===true,owner:grant.role==='owner'});
    }
    async function joiningEmail(state,id,template='ho-joining'){
      if(!isCrewManifest(template))throw new FvsbError('Invalid manifest template');
      const move=state.movements.find(m=>m.id===id&&m.active&&m.direction===manifestDirection(state.policy,template));
      if(!move)throw new FvsbError('Choose an active movement matching the manifest');
      const response=await crewDetailsRoute({sql,login,grant:operation,input:{action:'crewDetails'}});
      if(!response.ok)throw new FvsbError("Crew's details unavailable");
      const {roster}=await response.json();
      try{return crewRecipient(roster,state.people.find(p=>p.id===move.personId));}
      catch(error){throw new FvsbError(error.message);}
    }
    if(input.action==='fvsb.flights'){
      if(!canJoin||!['connect','search','status','disconnect'].includes(input.op))return json({error:'Flight search unavailable'},403);
      if(['connect','disconnect'].includes(input.op)&&operation.role!=='owner')return json({error:'Owner required'},403);
      if(input.op==='search'){
        const {state}=await workspaceRow(sql);
        const m=state.movements.find(x=>x.id===input.id&&x.active&&!x.executed&&!x.flightMode);
        const r=m&&state.rotations.find(x=>x.id===m.rotationId);
        if(!r||['Executed','Reconciliation','Closed'].includes(r.phase))return json({error:'กรุณาเลือกรอบงานที่เปิดอยู่'},400);
      }
      const {flightSearch}=await import('./fvsb-search.mjs');
      return flightSearch(sql,input,encryptionKey(),login);
    }
    if(input.action==='fvsb.ticketMail'){
      if(!['owner','coordinator'].includes(grant.role)||!grant.personal)return json({error:'Personal document permission required'},403);
      const {ticketMail}=await import('./fvsb-ticket-mail.mjs');
      try{return json(await ticketMail(input.file));}
      catch{return json({error:'อ่านอีเมลไม่ได้ กรุณาเลือก .msg หรือ .eml ไม่เกิน 3 MB หรือแนบตั๋วโดยตรง'},422);}
    }
    if(input.action==='fvsb.kantary'){
      if(!canJoin)return json({error:"ไม่มีสิทธิ์เข้าถึง Crew's details"},403);
      if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(input.id))throw new FvsbError('Invalid booking month');
      const {state}=await workspaceRow(sql);
      const response=await crewDetailsRoute({sql,login,grant:operation,input:{action:'crewDetails'}});
      if(!response.ok)throw new FvsbError("Crew's details unavailable");
      const {roster}=await response.json();
      const schedule=state.schedule?.archivedMonths?.[input.id]||state.schedule;
      const phones={};
      for(const row of schedule?.people||[]){
        if(!Object.entries(row.entries||{}).some(([day,code])=>day.startsWith(input.id+'-')&&code==='HO'))continue;
        const p=state.people.find(p=>p.id===row.personId&&p.classification==='Crew');
        if(p&&!p.phone)phones[p.id]=crewTelephone(roster,p);
      }
      return json({phones});
    }
    if(input.action==='fvsb.medicalProgram'||input.action==='fvsb.airport'){
      const medical=input.action==='fvsb.medicalProgram';
      if(!canJoin||(medical&&!grant.medical))
        return json({error:medical?'Medical and crew access required':"ไม่มีสิทธิ์เข้าถึง Crew's details"},403);
      const match=await movementLookup(sql,workspace,login,operation,grant,input);
      if(!match)throw new FvsbError(medical?'Choose HI':'Choose an active movement');
      const {roster,person,people}=match;
      if(medical){
        try{return json({program:ageProgram(rosterRow(roster,person),input.entityId)});}
        catch{return json({program:''});}
      }
      try{return json(airportMatch(roster,person,people));}
      catch(error){throw new FvsbError(error.message);}
    }
    if(input.action==='fvsb.joining'){
      if(!canJoin)return json({error:"ต้องมีสิทธิ์ Crew's details และ Personal documents"},403);
      const row=await workspaceRow(sql);
      return json({email:await joiningEmail(row.state,input.id,input.template)});
    }
    if (input.action==='fvsb.state') {
      if(process.env.FVSB_HOTEL_INVOICE_2027&&grant.finance)await syncHotelLedger(sql,commit);
      const same=input.scope===scope&&uuid(input.base);
      if(same){
        const [latest]=await sql.query('SELECT revision FROM fvsb_workspaces WHERE id=$1',[workspace]);
        if(latest?.revision===input.base)return json({unchanged:true,revision:input.base,scope});
      }
      const old=same&&remembered(sql,input.base);
      const row=await workspaceRow(sql);
      const state=project(row.state);
      const data=old?{base:input.base,patch:changes(project(old),state)}:{state};
      return json({...data,scope,revision:row.revision,grant,login});
    }
    if (input.action==='fvsb.events') {
      const categories=['general','personal','medical','finance'].filter(category=>permitted(grant,category));
      const rows=await sql.query(`SELECT id,actor,action,entity_id,created_at,details FROM fvsb_events
        WHERE category=ANY($1::text[]) AND ($2::text IS NULL OR entity_id=$2)
        ORDER BY created_at DESC,id DESC LIMIT 250`,[categories,uuid(input.entityId)?input.entityId:null]);
      return json({events:rows});
    }
    if (input.action==='fvsb.grants') {
      if (grant.role!=='owner') return json({error:'Owner access required'},403);
      return json({grants:await sql.query('SELECT login,role,personal,medical,finance FROM fvsb_grants ORDER BY login')});
    }
    if (input.action==='fvsb.download'||input.action==='fvsb.ticketFields') {
      if (!uuid(input.id)) return json({error:'Document not found'},404);
      const {state}=await workspaceRow(sql);
      const record=state.documents.find(d=>d.id===input.id);
      if (!record || !permitted(grant,record.category || categoryOf(record.kind))) return json({error:'Document not found'},404);
      const parseTicket=input.action==='fvsb.ticketFields';
      if(parseTicket&&(!grant.personal||record.kind!=='Personal'||!state.tasks.some(t=>t.id===record.taskId&&t.workflow==='Flight'&&/-ticket$/.test(t.key))))return json({error:'Ticket not found'},404);
      const [file]=await sql.query('SELECT mime,filename,sealed FROM fvsb_document_files WHERE document_id=$1',[record.id]);
      if (!file) return json({error:'Document not found'},404);
      const key=encryptionKey();
      if (!key) return json({error:'Private document storage is unavailable'},503);
      const bytes=unseal(file,record.id,key);
      await sql.query('INSERT INTO fvsb_events(id,actor,action,category,entity_id) VALUES($1,$2,$3,$4,$5)',
        [randomUUID(),login,parseTicket?'ticket.read':'document.download',record.category || categoryOf(record.kind),record.id]);
      if(parseTicket){
        if(file.mime!=='application/pdf')return json({error:'Expected PDF'},422);
        try{
          const {getDocumentProxy}=await import('unpdf');
          const {readTicketPages}=await import('./fvsb-ticket.mjs');
          const pdf=await getDocumentProxy(new Uint8Array(bytes),{isEvalSupported:false,useSystemFonts:false,verbosity:0});
          try{
            const {date,time,arrivalTime,origin,destination,flightNo,airline,pnr,travelCue}=await readTicketPages(pdf);
            return Response.json({date,time,arrivalTime,origin,destination,flightNo,airline,pnr,travelCue},{headers:{'Cache-Control':'private, no-store'}});
          }finally{await pdf.loadingTask.destroy();}
        }catch{return json({error:'Unreadable ticket'},422);}
      }
      return new Response(bytes,{headers:{'Content-Type':file.mime,'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.filename),
        'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    }
    if (input.action!=='fvsb.command') return json({error:'Unknown FVSB action'},404);
    const command=input.command;
    if (!command || !command.input || typeof command.input!=='object' || Array.isArray(command.input)) return json({error:'Invalid FVSB command'},400);
    if(command.action==='medical-reports'){
      if(!grant.medical||!grant.personal||!canPeople(operation,'crew'))return json({error:'Medical and crew access required'},403);
      const response=await crewDetailsRoute({sql,login,grant:operation,input:{action:'crewDetails'}});
      if(!response.ok)return response;
      const {roster,revision}=await response.json();
      if(!roster||(!scheduled&&revision!==command.input.rosterRevision))return json({error:'Reload crew details'},409);
      const row=await workspaceRow(sql);
      const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date());
      const result=(state,message='',pending=0)=>scheduled?json({ok:true,pending,review:!!message}):json({canImport:canJoin,pending,dates:expiryList(state,roster,today),certs:expiryList(state,roster,today,true),names:roster.rows.map(r=>r[1]),message});
      if(!canJoin||(!command.input.batch&&operation.role!=='owner'))return command.input.batch?json({error:'Medical import permission required'},403):result(row.state);
      try{
        let batchResult;
        if(command.input.batch){
          try{batchResult=reviewedBatch(row.state,roster,command.input.batch);}
          catch{return json({error:'ตรวจสอบชื่อหรือวันหมดอายุในไฟล์ Medical อีกครั้ง'},400);}
        }
        const {reports,message,pending,checked}=batchResult||await scanReports(row.state,roster);
        if(scheduled&&message==='ยังไม่ได้เชื่อม Google Drive')return json({ok:false},503);
        if(!batchResult&&message==='ยังไม่ได้เชื่อม Google Drive'&&row.state.documents.some(d=>d.reportSource?.endsWith(':reviewed')))
          return result(row.state,'ข้อมูลจาก Google Drive · อัปเดตล่าสุด '+row.state.documents.filter(d=>d.reportSource?.endsWith(':reviewed')).map(d=>d.createdAt).sort().at(-1).slice(0,10));
        const notice=message||(!scheduled&&!batchResult?'เชื่อมต่อ Google Drive แล้ว · ตรวจแล้ว '+checked+' ไฟล์':'');
        if(!reports.length)return result(row.state,notice);
        const state=structuredClone(row.state);
        const now=new Date().toISOString();
        for(const item of reports){
          const old=state.documents.find(d=>!!d.kor5===!!item.kor5&&d.reportSource?.split(':')[0]===item.source.split(':')[0]);
          if(old&&(old.reportName!==item.name||old.personId&&old.personId!==item.personId))
            return scheduled?json({ok:false},409):result(row.state,'ตรวจสอบชื่อในรายงานที่เปลี่ยนแปลง');
          const doc={id:randomUUID(),kind:'Medical',category:'medical',personId:item.personId,
            label:item.kor5?'Medical cert. คร.5':'Medical report',kor5:!!item.kor5,reportScanned:item.scanned,issuedOn:item.exam||'',expiry:item.expiry,reportName:item.name,
            reportSource:item.source,taskId:'',file:false,createdAt:now};
          if(old)state.documents.splice(state.documents.indexOf(old),1,doc);
          else state.documents.push(doc);
        }
        syncDocumentRenewals(state,{id:randomUUID,now,actor:login});
        const saved=await commit(sql,{state,revision:randomUUID(),previous:row.revision,actor:scheduled?'fvsb-drive-sync':login,
          action:'medical-reports',category:'medical',entity:null,taskEvents:[]});
        if(!saved)return json({error:'Reload crew details'},409);
        return result(state,notice,pending);
      }catch{if(scheduled)return json({ok:false},503);return result(row.state,'อ่าน Google Drive ไม่สำเร็จ · แสดงข้อมูลที่บันทึกไว้');}
    }
    if (command.action==='grant') return grant.role==='owner' ? await handleGrant(sql,login,command.input) : json({error:'Owner access required'},403);
    if(grant.role==='finance'&&command.action==='financial'&&command.input.cue&&!command.input.bookingId)return json({error:'Select an existing flight'},403);
    if(command.action==='financial'&&command.input.newRide&&!['owner','coordinator'].includes(grant.role))return json({error:'Select an existing transfer'},403);
    const financeAction=['financial','recurring-charge','remove-invoice'].includes(command.action) || command.action==='phase' && command.input.phase==='Closed';
    if (!['owner','coordinator'].includes(grant.role) && !(grant.role==='finance' && financeAction && grant.finance)) return json({error:'FVSB edit permission required'},403);
    if (['policy','reopen','limits','approve'].includes(command.action) && grant.role!=='owner') return json({error:'Owner access required'},403);
    if (command.action==='phase' && command.input.phase==='Closed' && !['owner','finance'].includes(grant.role)) return json({error:'Finance or Admin must close the rotation'},403);
    const row=await workspaceRow(sql);
    if(command.action==='medical-sync'){
      if(!grant.medical)return json({error:'Medical permission required'},403);
      const m=row.state.movements.find(m=>m.id===command.input.movementId&&m.active&&m.direction===row.state.policy.hiDirection);
      if(!m)throw new FvsbError('Choose HI');
      const years=affectedYears(row.state,row.state,m.id);
      if(process.env.FVSB_MEDICAL_SHEETS&&years.length){
        await sql.query(`INSERT INTO fvsb_medical_sheet_queue(year,revision)
          SELECT y,$2::uuid FROM unnest($1::text[]) AS t(y)
          ON CONFLICT(year) DO UPDATE SET revision=excluded.revision`,[years,randomUUID()]);
        return json({medicalSync:await drainMedical(sql).catch(()=>pendingMedical)});
      }
      return json({medicalSync:await syncMedical(row.state,years)});
    }
    if(command.action==='checklist-save'){
      const changes=command.input.changes;
      if(!Array.isArray(changes)||!changes.length||changes.length>32)return json({error:'Invalid checklist'},400);
      for(const change of changes){
        if(!change?.id)continue;
        const task=row.state.tasks.find(t=>t.id===change.id);
        if(!task||!permitted(grant,taskCategory(task)))return json({error:'Restricted task'},403);
      }
    }
    const linkedTask=row.state.tasks.find(t=>t.id===(command.action==='document'?command.input.taskId:command.input.id));
    if(command.action==='document'&&command.input.ticketInvoice&&(!grant.finance||!grant.personal))return json({error:'Finance and personal access required'},403);
    if (command.action==='booking' && command.input.type==='Medical' && !grant.medical) return json({error:'Medical permission required'},403);
    if(command.action==='document'&&linkedTask&&!permitted(grant,taskCategory(linkedTask)))return json({error:'Restricted task'},403);
    const category=command.action==='remove-ticket'?'personal':command.action==='document' ? attachmentCategory(command.input.kind,linkedTask) :
      command.action==='task' ? taskCategory(linkedTask) :
      command.action==='emergency'||command.action==='booking'&&command.input.type==='Medical' ? 'medical' :
      ['financial','recurring-charge','remove-invoice'].includes(command.action) || command.action==='phase' && command.input.phase==='Closed' ? 'finance' : 'general';
    if (!permitted(grant,category)) return json({error:'Restricted FVSB action'},403);
    if (input.revision!==row.revision) return json({error:'The FVSB workspace changed. Reload before saving.'},409);
    if(command.action==='person'&&!grant.personal){delete command.input.phone;delete command.input.email;}
    if(['email-draft','mail-template'].includes(command.action)&&command.input.template==='medical'&&!grant.medical)return json({error:'Medical permission required'},403);
    if(['email-draft','mail-template'].includes(command.action)&&isCrewManifest(command.input.template)){
      if(!canJoin)return json({error:'Crew and personal access required'},403);
      if(command.action==='email-draft'&&command.input.to!==await joiningEmail(row.state,command.input.movementId,command.input.template))
        return json({error:"อีเมลใน Crew's details เปลี่ยนแล้ว กรุณาเปิดร่างใหม่"},409);
    }
    const {state,result}=applyFvsb(row.state,command,{now:new Date().toISOString(),id:randomUUID,actor:login,enforceReview:true});
    let file;
    if (command.action==='document') state.documents.find(doc=>doc.id===result.id).category=category;
    if (command.action==='document'&&command.input.file) {
      const key=encryptionKey();
      if (!key) return json({error:'Private document storage is unavailable'},503);
      file=seal(command.input.file,result.id,key);
    }
    const revision=randomUUID();
    const previousTasks=new Map(row.state.tasks.map(task=>[task.id,task]));
    const taskEvents=state.tasks.flatMap(task=>{
      const before=previousTasks.get(task.id);
      if(!before&&command.action==='checklist-save'&&task.serviceCheck)
        return [{id:randomUUID(),entity:task.id,category:taskCategory(task),details:{from:null,to:task.status}}];
      if (!before || before.status===task.status) return [];
      return [{id:randomUUID(),entity:task.id,category:taskCategory(task),details:{from:before.status,to:task.status}}];
    });
    const syncing=command.action==='import'&&!!process.env.FVSB_KANTARY_SYNC;
    const kantary=syncing?kantaryJob(row.state,state,command.input):null;
    if(kantary&&canJoin){
      const response=await crewDetailsRoute({sql,login,grant:operation,input:{action:'crewDetails'}});
      if(response.ok)addPhones(kantary,state,(await response.json()).roster);
    }
    const medicalYears=process.env.FVSB_MEDICAL_SHEETS?affectedYears(row.state,state):undefined;
    const removed=['document','remove-ticket'].includes(command.action)?
      row.state.documents.filter(d=>d.file&&!state.documents.some(next=>next.id===d.id)).map(d=>d.id):[];
    if(removed.length&&!grant.personal)return json({error:'Personal permission required'},403);
    const saved=await commit(sql,{state,revision,previous:row.revision,actor:login,action:command.action,category,entity:command.action==='checklist-save'?null:result.id,file,taskEvents,kantary,medicalYears,removed});
    if (!saved) return json({error:'The FVSB workspace changed. Reload before saving.'},409);
    if(process.env.FVSB_HOTEL_INVOICE_2027&&(
      command.action==='booking'&&command.input.type==='Hotel'||
      command.action==='financial'&&state.bookings.some(b=>b.id===command.input.bookingId&&b.type==='Hotel')||
      command.action==='remove-invoice')){
      const {waitUntil}=await import('@vercel/functions').catch(()=>({}));
      const sync=syncHotelLedger(sql,commit,true);
      try{waitUntil(sync);}catch{await sync;}
    }
    if(process.env.FVSB_PLANNER_SHEET && ['import','movement'].includes(command.action)){
      const {waitUntil}=await import('@vercel/functions').catch(()=>({}));
      const sync=tryPlanner(sql);
      try{waitUntil(sync);}catch{await sync;}
    }
    const responseState=input.scope===scope&&input.delta===true
      ?{scope,base:row.revision,patch:changes(visible(row.state,grant,login,operation),visible(state,grant,login,operation))}
      :{scope,state:visible(state,grant,login,operation)};
    // The appointment job is durable in the same transaction as the booking.
    // Keep Google latency outside hotel/ride requests on Vercel.
    if(medicalYears?.length&&command.action==='booking'&&['Hotel','Transportation'].includes(command.input.type)&&process.env.VERCEL){
      const {waitUntil}=await import('@vercel/functions').catch(()=>({}));
      if(waitUntil){
        const sync=drainMedical(sql).catch(()=>pendingMedical);
        let medicalSync={ok:false,message:'กำลังซิงก์ Google Sheets'};
        try{waitUntil(sync);}catch{medicalSync=await sync;}
        return json({...responseState,revision,result,grant,login,
          ...(grant.medical?{medicalSync}:{})});
      }
    }
    // A remote failure must never cause a retry of the committed booking.
    const [kantarySync,appointmentSync]=await Promise.all([
      syncing?drainKantary(sql).catch(()=>({ok:false})):undefined,
      medicalYears?.length?drainMedical(sql).catch(()=>pendingMedical):undefined
    ]);
    let medicalSync;
    try{
      if(medicalYears)medicalSync=appointmentSync;
      else{
        const years=affectedYears(row.state,state);
        if(years.length)medicalSync=await syncMedical(state,years);
      }
    }catch{
      medicalSync={ok:false,message:'ยังไม่ซิงก์ไป Google Sheets กรุณาตรวจข้อมูลนัดและสิทธิ์การเชื่อมต่อ'};
    }
    return json({...responseState,revision,result,grant,login,kantarySync,...(grant.medical&&medicalSync?{medicalSync}:{})});
  } catch (error) {
    if (error instanceof FvsbError) return json({error:error.message},400);
    if (error?.code==='42P01') return json({error:'FVSB database migration is required'},503);
    return json({error:'FVSB could not complete the request'},500);
  }
}
