import {randomBytes,createHash,createCipheriv,createDecipheriv} from 'node:crypto';
import {json} from './harborflow.mjs';

const root='https://www.googleapis.com/drive/v3/';
const scope='https://www.googleapis.com/auth/drive.file';
const redirect='http://127.0.0.1:48379/callback';
const owner=()=>process.env.FVSB_TRAINING_DRIVE_OWNER?.toLowerCase();
function protect(key,data){
 const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);
 c.setAAD(Buffer.from('fv-training-drive'));
 const bytes=Buffer.concat([c.update(JSON.stringify(data)),c.final()]);
 return Buffer.concat([iv,c.getAuthTag(),bytes]).toString('base64');
}
function read(key,text){
 const b=Buffer.from(text,'base64'),c=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));
 c.setAAD(Buffer.from('fv-training-drive'));c.setAuthTag(b.subarray(12,28));
 return JSON.parse(Buffer.concat([c.update(b.subarray(28)),c.final()]).toString());
}
async function response(url,init){
 const r=await fetch(url,{...init,signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('Drive request failed');
 return r.json();
}
async function token(args){
 const t=await response('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({...args,client_id:process.env.FVSB_REPORT_CLIENT_ID,client_secret:process.env.FVSB_REPORT_CLIENT_SECRET})});
 if(!t.access_token||t.scope&&t.scope!==scope)throw Error('Scope mismatch');
 return t;
}
const api=(t,path,params={})=>response(root+path,{...params,headers:{Authorization:'Bearer '+t,...params.headers}});
const tag=value=>createHash('sha256').update(value).digest('hex');
async function folder(t,parent,name,ref){
 const found=await find(t,parent,ref);
 if(found)return found;
 const f=await api(t,'files?fields=id,shared,ownedByMe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
  name,parents:[parent],mimeType:'application/vnd.google-apps.folder',appProperties:{fv:tag(ref)}
 })});
 if(f.shared!==false||!f.ownedByMe)throw Error('Private folder required');
 return f.id;
}
async function find(t,parent,ref){
 const q="trashed=false and '"+parent+"' in parents and appProperties has {key='fv' and value='"+tag(ref)+"'}";
 const {files}=await api(t,'files?'+new URLSearchParams({q,fields:'files(id,shared,ownedByMe)'}));
 if(files.length>1||files.some(f=>f.shared!==false||!f.ownedByMe))throw Error('Check permissions');
 return files[0]?.id;
}
async function verify(t){
 const info=await api(t,'about?fields=user(emailAddress)');
 if(!owner()||info.user.emailAddress.toLowerCase()!==owner())throw Error('Wrong account');
}
export async function driveState(sql){
 if(!owner())return null;
 try{
  const [r]=await sql.query("SELECT folder FROM fvsb_training_drive WHERE id='active'");
  return r?.folder||null;
 }catch(e){if(e.code==='42P01')return null;throw e}
}
export async function driveTools(ctx){
 const {sql,login,input,owner:admin,encryptionKey}=ctx;
 if(!admin&&input.op!=='driveSync')return json({error:'Owner only'},403);
 if(!owner()||!process.env.FVSB_REPORT_CLIENT_ID||!encryptionKey())return json({error:'ยังไม่ได้ตั้งค่า Google Drive'},503);
 try{
  if(input.op==='driveSync')return json(await copyCertificate(ctx,input.id));
  if(input.op==='driveStart'){
   await sql.query('CREATE TABLE IF NOT EXISTS fvsb_training_drive (id text PRIMARY KEY, secret text NOT NULL, folder text, updated_at timestamptz NOT NULL DEFAULT now())');
   const verifier=randomBytes(48).toString('base64url'),state=randomBytes(32).toString('hex');
   await sql.query("DELETE FROM fvsb_training_drive WHERE id<>'active' AND updated_at<now()-interval '10 minutes'");
   await sql.query('INSERT INTO fvsb_training_drive(id,secret) VALUES ($1,$2)',[state,protect(encryptionKey(),{verifier,login})]);
   return json({url:'https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({
    client_id:process.env.FVSB_REPORT_CLIENT_ID,redirect_uri:redirect,scope,response_type:'code',access_type:'offline',prompt:'consent',login_hint:owner(),
    state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'
   })});
  }
  if(input.op!=='driveFinish'||!input.code||!/^[a-f0-9]{64}$/.test(input.state))throw Error();
  const [r]=await sql.query("DELETE FROM fvsb_training_drive WHERE id=$1 AND id<>'active' AND updated_at>now()-interval '10 minutes' RETURNING secret",[input.state]);
  const pending=read(encryptionKey(),r.secret);
  if(pending.login!==login)throw Error();
  const t=await token({code:input.code,code_verifier:pending.verifier,grant_type:'authorization_code',redirect_uri:redirect});
  if(!t.refresh_token||t.scope!==scope)throw Error();
  await verify(t.access_token);
  const existing=await driveState(sql);
  const id=existing||await folder(t.access_token,'root','FVSB Training Certificates','training-root');
  await checkRoot(t.access_token,id);
  await sql.query("INSERT INTO fvsb_training_drive(id,secret,folder) VALUES ('active',$1,$2) ON CONFLICT(id) DO UPDATE SET secret=excluded.secret,folder=excluded.folder,updated_at=now()",[protect(encryptionKey(),{refresh:t.refresh_token}),id]);
  return json({folder:id});
 }catch{return json({error:'เชื่อม Drive ไม่สำเร็จ ตรวจบัญชี สิทธิ์ และการอนุญาต Google'},409)}
}
async function checkRoot(t,id){
 const f=await api(t,'files/'+encodeURIComponent(id)+'?fields=shared,ownedByMe,trashed,appProperties');
 if(f.shared!==false||!f.ownedByMe||f.trashed||f.appProperties?.fv!==tag('training-root'))throw Error();
}
export async function copyCertificate({sql,saved,crew,login,encryptionKey,unseal},id){
 if(!owner()||!id)return {pending:true};
 const plan=saved.find(p=>Object.values(p.results||{}).some(r=>r.docId===id));
 const p=crew.find(x=>plan?.results?.[x.id]?.docId===id);
 if(!p)throw Error();
 const [cfg]=await sql.query("SELECT secret,folder FROM fvsb_training_drive WHERE id='active'");
 if(!cfg)return {pending:true};
 const key=encryptionKey(),{access_token:t}=await token({refresh_token:read(key,cfg.secret).refresh,grant_type:'refresh_token'});
 await verify(t);await checkRoot(t,cfg.folder);
 const person=await folder(t,cfg.folder,p.name,'crew:'+p.id);
 const dest=await folder(t,person,plan.course,'course:'+plan.course);
 let fileId=await find(t,dest,id);
 if(!fileId){
  const [file]=await sql.query('SELECT mime,filename,sealed FROM fvsb_document_files WHERE document_id=$1',[id]);
  const boundary=randomBytes(20).toString('hex');
  const meta={name:plan.results[p.id].expiry+' - '+file.filename,parents:[dest],appProperties:{fv:tag(id)}};
  const body=Buffer.concat([Buffer.from('--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify(meta)+'\r\n--'+boundary+'\r\nContent-Type: '+file.mime+'\r\n\r\n'),unseal(file,id,key),Buffer.from('\r\n--'+boundary+'--\r\n')]);
  const f=await response('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,shared,ownedByMe',{method:'POST',headers:{Authorization:'Bearer '+t,'Content-Type':'multipart/related; boundary='+boundary},body});
  if(f.shared!==false||!f.ownedByMe)throw Error();
  fileId=f.id;
  await sql.query("INSERT INTO fvsb_events(id,actor,action,category,entity_id) VALUES(gen_random_uuid(),$1,'training.drive','personal',$2)",[login,id]);
 }
 return {fileId};
}
