import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOperationsRoute} from '../api/operations.mjs';
import {scanReports} from '../lib/fvsb-report-import.mjs';

test('scheduled medical sync requires a secret and never returns personnel',async t=>{
 const original=process.env;
 process.env={DATABASE_URL:'test',CRON_SECRET:'x'.repeat(48)};
 t.after(()=>{process.env=original});
 const request=value=>new Request('https://example.test/api/operations',{headers:{authorization:'Bearer '+value}});
 const sql={query:async q=>q.includes('SELECT roster')?[{roster:{rows:[['1','Demo Person']]},revision:'test'}]:[]};
 const run=createOperationsRoute({database:()=>sql,loginFromRequest:()=>null});
 assert.equal((await run(request('x'.repeat(47)+'y'))).status,401);
 const response=await run(request(process.env.CRON_SECRET));
 assert.equal(response.status,503);
 assert.doesNotMatch(await response.text(),/Demo Person|dates|certs/);
});
test('do not reimport a previously reviewed file until modified',async()=>{
 const env={FVSB_DRIVE_FOLDER:'root',FVSB_GOOGLE_CLIENT_ID:'demo',FVSB_GOOGLE_CLIENT_SECRET:'test',FVSB_GOOGLE_REFRESH_TOKEN:'test'};
 let downloads=0;
 const mock=async url=>{
  if(url.includes('alt=media'))downloads++;
  if(url.includes('oauth2.'))return Response.json({access_token:'demo'});
  if(url.includes('files?'))return Response.json({files:url.includes('Crew')?[{id:'reports'}]:[{id:'file',version:'7',name:'Med Report_Alex Test Exp.05.03.2027.pdf',size:500,ownedByMe:true,shared:false,mimeType:'application/pdf',modifiedTime:'2026-03-04T09:00:00Z'}]});
  return Response.json({ownedByMe:true,shared:false});
 };
 const state={people:[],documents:[{reportSource:'file:reviewed',createdAt:'2026-12-23T00:00:00Z'}]};
 const result=await scanReports(state,{rows:[['1','Alex Test']]},env,mock);
 assert.equal(result.reports.length,0);
 assert.equal(downloads,0);
});
test('scheduled Drive scan only reads the pinned private folder and returns counts',async t=>{
 const original=process.env,realFetch=globalThis.fetch;
 process.env={DATABASE_URL:'test',CRON_SECRET:'y'.repeat(48),FVSB_DRIVE_FOLDER:'root',
   FVSB_REPORT_FOLDER:'reports',FVSB_REPORT_CLIENT_ID:'app',FVSB_REPORT_CLIENT_SECRET:'test',FVSB_REPORT_REFRESH_TOKEN:'refresh'};
 t.after(()=>{process.env=original;globalThis.fetch=realFetch});
 let listed=0;
 globalThis.fetch=async(url,options)=>{
   assert.ok(url.startsWith('https://oauth2.googleapis.com/')||url.startsWith('https://www.googleapis.com/drive/v3/files'));
   if(url.includes('oauth2.')){
     assert.equal(options.body.get('client_id'),'app');
     return Response.json({access_token:'demo'});
   }
   if(!url.includes('files?'))return Response.json({ownedByMe:true,shared:false});
   const filter=new URL(url).searchParams.get('q');
   if(filter.includes('Crew medical report'))return Response.json({files:[{id:'reports'}]});
   assert.ok(filter.includes("'reports' in parents"));
   listed++;
   return Response.json({files:[]});
 };
 const sql={query:async q=>q.includes('SELECT roster')?[{roster:{rows:[['1','Demo Person']]},revision:'test'}]:[]};
 const run=createOperationsRoute({database:()=>sql,loginFromRequest:()=>null});
 const req=()=>new Request('https://example.test/api/operations',{headers:{authorization:'Bearer '+process.env.CRON_SECRET}});
 assert.deepEqual(await (await run(req())).json(),{ok:true,pending:0,review:false});
 process.env.FVSB_REPORT_FOLDER='elsewhere';
 assert.equal((await run(req())).status,503);
 assert.equal(listed,1);
});
