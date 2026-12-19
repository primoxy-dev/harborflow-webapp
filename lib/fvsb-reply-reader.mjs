import PostalMime from 'postal-mime';
import {replyThread} from './fvsb-reply.mjs';

const oneLine=s=>String(s||'').replace(/[\x00-\x1f]+/g,' ').trim();
const addresses=list=>(list||[]).flatMap(x=>x.group||[x]).map(x=>x.address).filter(Boolean);
const valid=s=>/^[^<>\s,;@]+@[^<>\s,;@]+$/.test(s);
const plain=html=>String(html||'').slice(0,150000).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
  .replace(/<(?:br|\/p|\/div|\/tr)\b[^>]*>/gi,'\n').replace(/<[^>]{1,2000}>/g,' ')
  .replace(/&nbsp;/gi,' ').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&amp;/gi,'&').replace(/[ \t]+/g,' ').replace(/\n\s*\n/g,'\n\n');
export async function readFlightReply(file,login){
  if(!/\.(eml|msg)$/i.test(file?.name)||typeof file.data!=='string'||file.data.length>2800000)throw Error('Invalid mail file');
  const raw=Buffer.from(file.data,'base64');
  if(!raw.length||raw.length>2097152)throw Error('Invalid mail size');
  const msg=/\.msg$/i.test(file.name);
  let fallback={};
  if(msg){
    if(raw.subarray(0,8).toString('hex')!=='d0cf11e0a1b11ae1')throw Error('Invalid MSG');
    const {readMessagePreview}=await import('./provision-email-preview.mjs');
    fallback=readMessagePreview(raw,true);
  }
  const email=await PostalMime.parse(msg?(fallback.headers||'')+'\r\n\r\n':raw,{maxNestingDepth:12});
  const header=key=>email.headers.find(h=>h.key===key)?.value||'';
  const self=new Set([login,header('delivered-to'),header('x-original-to'),fallback.receivedBy].filter(Boolean).map(x=>x.trim().toLowerCase()));
  const used=new Set();
  const unique=list=>list.filter(x=>{
    const key=x.toLowerCase();
    if(!valid(x)||used.has(key)||self.has(key))return false;
    used.add(key);return true;
  });
  const from=email.from?.address||fallback.sender;
  const list=(key)=>email[key]?.length?addresses(email[key]):(fallback[key+'List']||[]);
  const to=list('to'),cc=list('cc');
  const replyTo=unique(email.replyTo?.length?addresses(email.replyTo):[from].filter(Boolean));
  if(!valid(from)||!replyTo.length)throw Error('Missing sender');
  const replyCc=unique([...to,...cc]);
  const subject=oneLine(email.subject||fallback.subject);
  const body=(msg?fallback.body||plain(fallback.html):email.text||plain(email.html)).trim();
  if(!subject||subject.length>196||!body||replyCc.join('; ').length>2000||replyTo.join('; ').length>2000)throw Error('Invalid message');
  const messageId=email.messageId||fallback.messageId;
  const references=(email.references||email.inReplyTo||'').match(/<[^<>]+>/g)||[];
  const thread=replyThread({messageId,references});
  const limit=Math.max(3500,10400-to.join('; ').length-cc.join('; ').length);
  return {from,to:to.join('; '),cc:cc.join('; '),date:oneLine(email.date||fallback.date),subject,
    replyTo:replyTo.join('; '),replyCc:replyCc.join('; '),...thread,
    truncated:body.length>limit,body:body.length>limit?body.slice(0,limit)+'\n[Earlier text omitted]':body};
}
