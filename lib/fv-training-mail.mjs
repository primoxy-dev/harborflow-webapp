import PostalMime from 'postal-mime';
import {scheduleRows} from './fv-training-tools.mjs';
export async function readTrainingMail(file){
 if(typeof file?.data!=='string'||file.data.length>4000000||!/\.(msg|eml)$/i.test(file.name))throw Error('Invalid mail');
 const raw=Buffer.from(file.data,'base64');
 let body='',subject='',workbook;
 const add=(name,content)=>{
  if(/\.xlsx$/i.test(name)&&content){
   if(workbook)throw Error('Multiple workbooks');
   if(content.byteLength>2900000)throw Error('Too large');
   workbook=Buffer.from(content).toString('base64');
  }
 };
 if(/\.msg$/i.test(file.name)){
  if(raw.subarray(0,8).toString('hex')!=='d0cf11e0a1b11ae1')throw Error('Invalid MSG');
  const reader=(await import('@kenjiuno/msgreader')).default;
  const msg=new reader.default(raw),m=msg.getFileData();body=m.body||'';subject=m.subject||'';
  for(const a of m.attachments||[])if(a.dataId!=null&&!a.innerMsgContent&&!a.attachmentHidden&&/\.xlsx$/i.test(a.fileName||''))add(a.fileName,msg.getAttachment(a).content);
 }else{
  const m=await PostalMime.parse(raw,{maxNestingDepth:10,rfc822Attachments:true});
  body=m.text||'';subject=m.subject||'';
  for(const a of m.attachments)add(a.filename,a.content);
 }
 const provider=/LS Engineering/i.test(subject+' '+body)?'LS Engineering':'';
 const rows=workbook?[]:scheduleRows(body.split(/\r?\n/).map(v=>[v]),provider);
 if(rows.length>100)throw Error('Too many rows');
 return {provider,rows,workbook};
}
