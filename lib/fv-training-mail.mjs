import PostalMime from 'postal-mime';
import {scheduleRows} from './fv-training-tools.mjs';
export async function readTrainingMail(file){
 if(typeof file?.data!=='string'||file.data.length>4000000||!/\.(msg|eml)$/i.test(file.name))throw Error('Invalid mail');
 const raw=Buffer.from(file.data,'base64');
 let body='',html='',subject='',workbook;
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
  const msg=new reader.default(raw),m=msg.getFileData();html=m.html||"";body=m.body||'';subject=m.subject||'';
  for(const a of m.attachments||[])if(a.dataId!=null&&!a.innerMsgContent&&!a.attachmentHidden&&/\.xlsx$/i.test(a.fileName||''))add(a.fileName,msg.getAttachment(a).content);
 }else{
  const m=await PostalMime.parse(raw,{maxNestingDepth:10,rfc822Attachments:true});
  html=m.html||"";body=m.text||'';subject=m.subject||'';
  for(const a of m.attachments)add(a.filename,a.content);
 }
 const mog=/\b(?:MOGIT|MOG Industry Training)\b/i.test(subject+' '+body);
 const provider=mog?'MOG Industry Training':/LS Engineering/i.test(subject+' '+body)?'LS Engineering':'';
 const rows=workbook?[]:mog?mogVacancies(body):scheduleRows(body.split(/\r?\n/).map(v=>[v]),provider);
 if(mog&&!workbook&&html&&!rows.length)rows.push(...mogVacancies(mogHtmlText(html)));
 if(rows.length>100)throw Error('Too many rows');
 return {provider,rows,workbook};
}

// MOG publishes recurring rules and dated vacancies together. Only dated
// vacancies are individual sessions. Seat counts are a preview snapshot.
function mogVacancies(text){
 const rows=[];
 let site='',course='';
 for(const raw of text.split(/[\r\n]+/)){
  const line=raw.replace(/\s+/g,' ').trim();
  if(!line)continue;
  if(/^(?:l[ae][ae]m ?chabang|songkhla)$/i.test(line)){
   site=/^s/i.test(line)?'Songkhla':'Laem Chabang';course='';continue;
  }
  if(!site)continue;
  const m=line.match(/^([^:]{0,160}):\s*(?:(\d{1,2})(?:\/(\d{1,2}))?\s*[-–]\s*)?(\d{1,2})\/(\d{1,2})\/(20\d\d)\s*\/\s*(\d{1,4}) seats? available\.?$/i);
  if(!m){course='';continue}
  const [,name,d1,m1,d2,m2,year,seats]=m;
  if(name.trim())course=name.trim();
  if(!course)continue;
  const start=(d1||d2)+'/'+(m1||m2)+'/'+year,end=d2+'/'+m2+'/'+year;
  const [row]=scheduleRows([['Course','Start','End'],[course,start,end]],'MOG Industry Training · '+site);
  if(row)rows.push({...row,availableSeats:Number(seats)});
 }
 return rows;
}
function mogHtmlText(html){
 const source=typeof html==='string'?html:Buffer.from(html).toString('utf8');
 return source.replace(/[\r\n]+/g,' ').replace(/<(?:br\b|\/(?:p|div|tr)\b)[^<>]*>/gi,'\n')
  .replace(/<[^<>]*>/g,'').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/&ndash;/gi,'–');
}
