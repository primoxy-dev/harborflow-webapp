import PostalMime from 'postal-mime';
import {itineraryFields,invoiceFields} from './fvsb-ticket.mjs';

export async function ticketMail(file){
 if(typeof file?.data!=='string'||file.data.length>4000000||!/\.(msg|eml)$/i.test(file.name))throw Error('Invalid mail');
 const raw=Buffer.from(file.data,'base64');
 const files=[];
 let subject='',text='',html='',size=0,oversized=false;
 function add(name,content,inline){
   const bytes=Buffer.from(content);
   const pdf=bytes.subarray(0,5).toString()==='%PDF-';
   const ext=pdf?'pdf':bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a'?'png':bytes.subarray(0,3).toString('hex')==='ffd8ff'?'jpg':'';
   if(!ext||(!pdf&&inline))return;
   if(bytes.length>2097152){oversized=true;return;}
   if(files.length>=25||(size+=bytes.length)>3000000)throw Error('Too many files');
   const label=String(name||'Ticket').replace(/\x00/g,'').trim().split(/[\\/]/).pop().replace(/\.[^.]+$/,'').replace(/[\x00-\x1f\u202a-\u202e]/g,'').slice(0,110);
   files.push({name:(label||'Ticket')+'.'+ext,data:bytes.toString('base64')});
 }
 if(/\.msg$/i.test(file.name)){
   if(raw.subarray(0,8).toString('hex')!=='d0cf11e0a1b11ae1')throw Error('Invalid MSG');
   const {default:reader}=await import('@kenjiuno/msgreader');
   const msg=new reader.default(raw);
   const mail=msg.getFileData();
   if(mail.error||mail.attachments?.length>100)throw Error('Invalid MSG');
   subject=mail.subject;text=mail.body;html=mail.bodyHtml||(mail.html?new TextDecoder().decode(mail.html):'');
   for(const a of mail.attachments||[]){
     if(a.innerMsgContent||a.attachmentHidden||a.dataId==null)continue;
     const part=msg.getAttachment(a);
     if(part.content)add(part.fileName||a.fileName,part.content,!!a.attachContentId);
   }
 }else{
   const mail=await PostalMime.parse(raw,{maxNestingDepth:12,rfc822Attachments:true});
   subject=mail.subject;text=mail.text;html=mail.html;
   for(const a of mail.attachments)if(a.content)add(a.filename,a.content,a.disposition==='inline'||a.related);
 }
 const body=String(text||String(html||'').slice(0,100000).replace(/<[^>]{1,1200}>/g,' ').replace(/&nbsp;/gi,' ')).slice(0,40000)
   .split(/(?:^-+\s*Original Message|^From:\s|^On .+ wrote:)/im)[0];
 const fields=files.length===1&&!oversized?itineraryFields((subject||'')+'\n'+body):{};
 Object.assign(fields,files.length===1&&!oversized?invoiceFields(body):{});
 return {files,fields,oversized};
}
