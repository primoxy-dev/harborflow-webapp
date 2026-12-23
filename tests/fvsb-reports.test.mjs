import {test} from 'node:test';
import assert from 'node:assert/strict';
import {extractExpiry,identifyReport,directoryMatches,expiryList,scanReports,pdfText} from '../lib/fvsb-report-import.mjs';
import {medicalDates,namedReport} from '../lib/fvsb-report-import.mjs';
import {expiryWarning,reportStatus,examLimit} from '../lib/fvsb-medical.mjs';

const state={people:[{name:'Test Alex',id:'a'},{name:'Demo Lee',id:'b'}],documents:[]};
const rows=[['1','Alex Test'],['2','Lee Demo']];
const matches=directoryMatches(state,rows);
const line='Patient: Mr. Alex Test   Date of expiry: 21 Jan 2027';
test('medical expiry accepts explicit dates and rejects uncertain ones',()=>{
 assert.equal(extractExpiry(line),'2027-01-21');
 assert.equal(extractExpiry('วันหมดอายุ ๒๑ ม.ค. ๒๕๗๐'),'2027-01-21');
 assert.equal(extractExpiry('Valid until: 2028-02-29'),'2028-02-29');
 assert.equal(extractExpiry('Expiry date (dd/mm/yyyy) 02/04/2027'),'2027-04-02');
 for(const input of ['Expiry date: 02/04/2027','Issued on: 28 Jan 2027','Valid until: 29/02/2027',line+' Expiry: 21 Feb 2027'])
   assert.equal(extractExpiry(input),'');
});
test('reports require a unique crew member and preserve the row association',()=>{
 assert.equal(identifyReport(line,rows,matches).personId,'a');
 assert.equal(identifyReport(line+' Lee Demo',rows,matches),undefined);
 assert.equal(identifyReport(line,rows,directoryMatches({...state,people:[...state.people,state.people[0]]},rows)),undefined);
 assert.equal(identifyReport('Alex Expiry 21 Jan 2027',rows,matches),undefined);
 const s={...state,documents:[{personId:'a',kind:'Medical',expiry:'2027-01-21'}]};
 assert.deepEqual(expiryList(s,{rows:[...rows].reverse()},'2026-12-28'),['','2027-01-21']);
 assert.match(expiryWarning(reportStatus(s.documents,'a','2027-01-20')),/เหลือ 1 วัน/);
 assert.equal(expiryWarning(reportStatus(s.documents,'a','2026-01-20')),'');
});
function fixturePdf(){
 const stream='BT /F1 12 Tf 45 650 Td (Medical report Patient: Mr. Alex Test Medical report expiry date: 21 Jan 2027) Tj ET';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
 '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
 '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream'];
 let body='%PDF-1.4\n',xref='xref\n0 6\n0000000000 65535 f \n';
 for(const [i,obj] of objects.entries()){
   xref+=String(body.length).padStart(10,'0')+' 00000 n \n';
   body+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';
 }
 return new TextEncoder().encode(body+xref+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+body.length+'\n%%EOF');
}
test('private PDF import extracts expiry, skips shared files and avoids rescanning',async()=>{
 assert.equal(extractExpiry(await pdfText(fixturePdf())),'2027-01-21');
 let downloads=0;
 const file={id:'file',mimeType:'application/pdf',version:'1',shared:false,ownedByMe:true,size:700};
 const env={FVSB_DRIVE_FOLDER:'root',FVSB_GOOGLE_CLIENT_ID:'id',FVSB_GOOGLE_CLIENT_SECRET:'test',FVSB_GOOGLE_REFRESH_TOKEN:'test'};
 const mock=async url=>{
   if(url.includes('alt=media')){downloads++;return new Response(fixturePdf());}
   if(url.includes('oauth2.'))return Response.json({access_token:'demo'});
   if(url.includes('files?'))return Response.json({files:url.includes('mimeType')&&url.includes('Crew')?[{id:'reports'}]:[file,{...file,id:'second',shared:true}]});
   return Response.json({ownedByMe:true,shared:false});
 };
 const {reports}=await scanReports(state,{rows},env,mock);
 assert.equal(reports[0].expiry,'2027-01-21');
 assert.equal(reports[0].personId,'a');
 await scanReports({...state,documents:[{reportSource:'file:1',reportScanned:true,personId:'a'}]},{rows},env,mock);
 assert.equal(downloads,1);
});
test('annual and optional certificate deadlines are independent and capped',()=>{
 assert.equal(examLimit('2026-03-23'),'2027-03-22');
 assert.equal(examLimit('2024-02-29',true),'2026-02-28');
 assert.equal(examLimit('2025-02-29'),'');
 const text='Medical report Date of examination: 23 MAR 2026\fMedical Certificate Seafarer Passport Date of expiry: 01 JAN 2030 Certificate Expiry Date: 22 MAR 2030 Date of Examination: 23 MAR 2026';
 assert.deepEqual(medicalDates(text).map(d=>d.expiry),['2027-03-22','2028-03-22']);
 assert.deepEqual(medicalDates('Medical report Date of examination: 23 MAR 2026 Report valid until: 10 FEB 2027').map(d=>d.expiry),['2027-02-10']);
 assert.deepEqual(medicalDates('Appointment Kor5 yes Date of examination 23 MAR 2026'),[]);
 const docs=[{personId:1,kind:'Medical',expiry:'2027-03-22'},{personId:1,kind:'Medical',kor5:true,expiry:'2028-03-22'}];
 assert.equal(reportStatus(docs,1,'2027-03-23').valid,false);
 assert.equal(reportStatus(docs,1,'2027-03-23','2027-03-23',true).valid,true);
 const file=namedReport('FVSB-TH0001 Med Report_MR.Alex Test - Exp. 22.03.2027.pdf',matches);
 assert.equal(file.expiry,'2027-03-22');
 assert.equal(file.kor5,false);
 for(const prefix of ['','01. ','40. ']){
   assert.deepEqual(namedReport(prefix+'MR. ALEX TEST - MEDICAL REPORT - EXP. 22.MAR.2027.pdf',matches),file);
 }
 for(const date of ['31.FEB.2027','22.XXX.2027','00.MAR.2027']){
   assert.equal(namedReport('01. MR. ALEX TEST - MEDICAL REPORT - EXP. '+date+'.pdf',matches),undefined);
 }
 assert.equal(namedReport('Kor5_Test Alex_Exp.22.03.2028.pdf',matches).kor5,true);
});

import {reviewedBatch} from '../lib/fvsb-report-import.mjs';
test('reviewed report batch requires valid dates, preserves identities and deduplicates imports',()=>{
 const file={id:'demo_source_0001',name:'Test Alex',annual:'2027-01-24',certificate:'2028-01-24'};
 const batch={format:'fv-medical-1',files:[file]};
 const {reports}=reviewedBatch(state,{rows},batch);
 assert.equal(reports.length,2);
 assert.equal(reports[0].personId,'a');
 const documents=reports.map(r=>({...r,reportSource:r.source,reportName:r.name}));
 assert.equal(reviewedBatch({...state,documents},{rows},batch).reports.length,0);
 for(const bad of [{name:'Lee Demo'},{annual:'2027-02-29'},{id:'bad'}]){
  assert.throws(()=>reviewedBatch({...state,documents},{rows},{...batch,files:[{...file,...bad}]}));
 }
});
