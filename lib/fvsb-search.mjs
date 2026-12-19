import {createCipheriv,createDecipheriv,randomBytes,randomUUID} from 'node:crypto';
import {json} from './harborflow.mjs';
import {parseFlightLine} from './fvsb-service-flow.mjs';

const freshCache=row=>Object.fromEntries(Object.entries(row.cache||{}).filter(([,v])=>v.at>Date.now()-6*3600000));
const scope=Buffer.from('harborflow/fvsb/serpapi/v1');
function encrypt(value,key){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(scope);
  const bytes=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64');
}
function decrypt(value,key){
  const bytes=Buffer.from(value,'base64');
  const cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
  cipher.setAAD(scope);
  cipher.setAuthTag(bytes.subarray(12,28));
  return Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString('utf8');
}
async function request(path,key,params={}){
  const url=new URL('https://serpapi.com/'+path+'.json');
  url.search=new URLSearchParams({...params,api_key:key});
  const res=await fetch(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(path==='account'?5000:16000)});
  if(!res.ok)throw Error('provider');
  const data=await res.json();
  if(data.error)throw Error('provider');
  return data;
}
export function freeQuota(a){
  if(a.plan_monthly_price!==0||!/^free(?: plan)?$/i.test(a.plan_name||'')&&a.plan_id!=='free'||
    !Number.isInteger(a.searches_per_month)||a.searches_per_month<1||!Number.isInteger(a.plan_searches_left)||
    !Number.isInteger(a.this_month_usage)||!Number.isInteger(a.this_hour_searches)||a.account_status!=='Active')return null;
  const limit=Math.min(250,a.searches_per_month);
  return {limit,left:Math.max(0,Math.min(limit,limit-a.this_month_usage,a.plan_searches_left)),
    hourly:Math.max(0,Math.min(50,a.account_rate_limit_per_hour??50)-a.this_hour_searches)};
}
export function flightsFrom(data,from,to,date){
  const found=new Map();
  for(const trip of [...(data.best_flights||[]),...(data.other_flights||[])]){
    if(trip.flights?.length!==1)continue;
    const f=trip.flights[0],a=f.departure_airport,b=f.arrival_airport;
    if(!from.split(',').includes(a?.id)||!to.split(',').includes(b?.id)||a.time?.slice(0,10)!==date)continue;
    const line=[f.flight_number,a.id,b.id,a.time.slice(11),b.time?.slice(11)].join(' ');
    const v=parseFlightLine(line);
    if(!v)continue;
    const normalized=[v.flightNo,v.origin,v.destination,v.time,v.arrivalTime].join(' ').replaceAll(':','');
    const price=Number.isFinite(trip.price)&&trip.price>0?trip.price:null;
    if((found.get(normalized)?.price??Infinity)<=(price??Infinity)&&found.has(normalized))continue;
    found.set(normalized,{date,line:normalized,price,airline:String(f.airline||'').slice(0,60),arrivalDate:b.time.slice(0,10)});
  }
  return [...found.values()].sort((a,b)=>a.line.split(' ')[3].localeCompare(b.line.split(' ')[3])).slice(0,40);
}
// One shared lease serializes quota checks across serverless instances. No crew identifiers leave HarborFlow.
export async function flightSearch(sql,input,key,login){
  const env=process.env.SERPAPI_API_KEY?.trim();
  const {op,from,to,date}=input;
  if(op==='search'){
    const valid=v=>typeof v==='string'&&/^(?:[A-Z]{3}|BKK,DMK)$/.test(v);
    if(!valid(from)||!valid(to)||from.split(',').some(c=>to.split(',').includes(c))||
      typeof date!=='string'||!/^20\d\d-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||
      new Date(date).toISOString().slice(0,10)!==date||date<new Date(Date.now()+7*3600000).toISOString().slice(0,10))
      return json({error:'ตรวจสอบสนามบินและวันที่บิน ต้องไม่เป็นวันที่ผ่านมาแล้ว'},400);
  }
  const lease=randomUUID();
  let acquired=false;
  try{
    await sql.query("CREATE TABLE IF NOT EXISTS fvsb_search_settings (id int PRIMARY KEY, secret text, lease uuid, until_at timestamptz, cache jsonb NOT NULL DEFAULT '{}', updated_by text, updated_at timestamptz)");
    const [row]=op==='status'?await sql.query("SELECT secret,cache FROM fvsb_search_settings WHERE id=1"):await sql.query("INSERT INTO fvsb_search_settings(id,lease,until_at) VALUES(1,$1,now()+interval '45 seconds') ON CONFLICT(id) DO UPDATE SET lease=$1,until_at=now()+interval '45 seconds' WHERE fvsb_search_settings.until_at IS NULL OR fvsb_search_settings.until_at<now() RETURNING secret,cache",[lease]);
    if(!row&&op!=='status')return json({error:'มีการค้นหาอยู่ กรุณาลองอีกครั้งในอีกสักครู่'},429);
    acquired=op!=='status';
    if(op==='connect'||op==='disconnect'){
      if(env||!key)return json({error:'กรุณาตรวจการตั้งค่าที่เซิร์ฟเวอร์'},409);
      let secret=null,quota=null;
      if(op==='connect'){
        const token=String(input.token||'').trim();
        if(!/^[a-zA-Z0-9_-]{24,160}$/.test(token))return json({error:'กรุณาตรวจสอบ SerpApi Key'},400);
        quota=freeQuota(await request('account',token));
        if(!quota)return json({error:'เชื่อมต่อได้เฉพาะบัญชี Free ที่เปิดใช้งานอยู่'},403);
        secret=encrypt(token,key);
      }
      await sql.query("UPDATE fvsb_search_settings SET secret=$1, cache='{}', updated_by=$2, updated_at=now() WHERE lease=$3",[secret,login,lease]);
      return json({connected:!!secret,quota});
    }
    const token=env||(row?.secret&&decrypt(row.secret,key));
    if(!token)return json({connected:false});
    const quota=freeQuota(await request('account',token));
    if(!quota)return json({error:'ยืนยันแผน Free ไม่ได้ จึงหยุดค้นหา'},403);
    const status={connected:true,quota,managed:!!env};
    if(op==='status'){
      const prefix=from+':'+to+':';
      const entries=Object.entries(freshCache(row||{})).filter(([k])=>k.startsWith(prefix));
      return json({...status,results:Object.fromEntries(entries)});
    }
    const id=[from,to,date].join(':');
    const cache=freshCache(row);
    if(cache[id])return json({...status,...cache[id],cached:true});
    if(!quota.left||!quota.hourly)return json({...status,limited:true});
    const data=await request('search',token,{engine:'google_flights',type:'2',stops:'1',currency:'THB',gl:'th',hl:'en',departure_id:from,arrival_id:to,outbound_date:date});
    const result={at:Date.now(),flights:flightsFrom(data,from,to,date)};
    cache[id]=result;
    await sql.query('UPDATE fvsb_search_settings SET cache=$1::jsonb WHERE lease=$2',[JSON.stringify(cache),lease]);
    quota.left--;quota.hourly--;
    return json({...status,...result,cached:false});
  }catch{
    return json({error:'เชื่อมต่อ SerpApi ไม่สำเร็จ กรุณาตรวจสอบคีย์หรือทดลองใหม่ภายหลัง'},502);
  }finally{
    if(acquired)await sql.query('UPDATE fvsb_search_settings SET lease=null,until_at=null WHERE lease=$1',[lease]).catch(()=>{});
  }
}
