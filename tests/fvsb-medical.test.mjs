import test from 'node:test';
import assert from 'node:assert/strict';
import {reportStatus,ageProgram,programs,medicalRows,headers} from '../lib/fvsb-medical.mjs';
import {affectedYears,planSheet,syncMedical} from '../lib/fvsb-medical-drive.mjs';
import {sections} from '../lib/fvsb-service-flow.mjs';
import {medicalClient,syncYear,drainMedical} from '../lib/fvsb-medical-sync.mjs';
import {months as monthTabs,monthHeaders as columns} from '../lib/fvsb-medical-sheet.mjs';

test('Medical precedes Training and age is evaluated on the appointment day',()=>{
 assert.deepEqual(sections.slice(2,4).map(x=>x[0]),['Medical','Training']);
 const dob=['','','',5,'Jan',1987];
 assert.equal(ageProgram(dob,'2027-01-04'),programs[0]);
 assert.equal(ageProgram(dob,'2027-01-05'),programs[1]);
 assert.equal(ageProgram([],'2027-01-05'),'');
});
test('medical sync refuses the hotel identity, hotel file and unapproved years',()=>{
 const env={FVSB_KANTARY_SYNC:JSON.stringify({account:'hotel',sheet:'hotelFile'})};
 for(const [account,sheet] of [['hotel','medicalFile'],['medical','hotelFile']]){
   env.FVSB_MEDICAL_SHEETS=JSON.stringify({account,files:{2027:sheet}});
   assert.throws(()=>medicalClient('2027',env),/separate medical/);
   assert.throws(()=>medicalClient('2028',env),/unconfigured year/);
 }
});
test('sync routes HI to monthly tab, never exports PDF reports, rejects partial workbook',async()=>{
 const tabs=monthTabs.map((title,i)=>({...grid([[],[],columns]),properties:{title,sheetId:i,gridProperties:{rowCount:1000}}}));
 let writes=[];
 const connect=async()=>({read:async()=>tabs,write:async requests=>writes.push(requests)});
 await syncYear({...s,documents:[{kind:'Medical',label:'secret.pdf'}]},'2027',connect);
 assert.equal(writes[0][0].updateCells.start.sheetId,0);
 assert.doesNotMatch(JSON.stringify(writes),/secret.pdf/);
 tabs.pop();
 await assert.rejects(syncYear(s,'2027',connect),/unexpected tabs/);
 assert.equal(writes.length,1);
});
test('failed sync keeps pending year available for retry',async()=>{
 const calls=[];
 const sql={query:async q=>{calls.push(q);return [{year:'2027',state:s,revision:'r'}]}};
 const outcome=await drainMedical(sql,async()=>{throw Error('offline')});
 assert.equal(outcome.ok,false);
 assert.match(calls.at(-1),/lease_until=NULL/);
 assert.ok(!calls.some(q=>q.startsWith('DELETE')));
});
test('report status distinguishes missing, expired and expires before boarding',()=>{
 const docs=[{kind:'Medical',personId:'p',expiry:'2027-01-04'}];
 assert.equal(reportStatus(docs,'other','2027-01-03','2027-01-04').valid,false);
 assert.equal(reportStatus(docs,'p','2027-01-03','2027-01-04').valid,true);
 assert.equal(reportStatus(docs,'p','2027-01-03','2027-01-05').valid,false);
 assert.equal(reportStatus(docs,'p','2027-01-05','2027-01-06').label,'หมดอายุแล้ว');
});
const visit={id:'v',movementId:'hi',rotationId:'r',date:'2027-01-05',type:'Medical',time:'13:00',details:{program:programs[0],kor5:'yes'}};
const s={policy:{hiDirection:'Outbound'},movements:[{id:'hi',rotationId:'r',personId:'p',active:true,direction:'Outbound'}],
 people:[{id:'p',name:'Test Passenger'}],bookings:[visit,
 {type:'Flight',rotationId:'r',members:['hi'],date:'2027-01-06',details:{flightNo:'X123'}},
 {type:'Flight',rotationId:'z',members:['hi'],date:'2027-01-06',details:{flightNo:'Z000'}},
 {type:'Hotel',movementId:'hi',rotationId:'r',vendor:'Test Hotel',details:{checkIn:'2027-01-05'}},
 {type:'Transportation',movementId:'hi',rotationId:'r',date:'2027-01-05',details:{pickup:'U-Tapao',destination:'Test Hotel'}}]};
test('medical export includes only services for the same HI and updates both years when rescheduled',()=>{
 const rows=medicalRows(s,'2027');
 assert.deepEqual(rows[0].values,['Test Passenger','2027-01-05 13:00',programs[0],'yes','Test Hotel 2027-01-05','2027-01-06 X123','2027-01-05 U-Tapao → Test Hotel']);
 assert.deepEqual(affectedYears(s,{...s,bookings:[{...visit,date:'2028-01-05'}]}),['2027','2028']);
 assert.deepEqual(affectedYears(s,s),[]);
 assert.deepEqual(medicalRows({...s,bookings:[{...visit,status:'Cancelled'}]},'2027'),[]);
});
const grid=values=>({properties:{sheetId:0,gridProperties:{rowCount:100}},data:[{rowData:values.map(row=>({values:row.map(formattedValue=>({formattedValue}))}))}]});
test('keep manually entered appointments and fill only missing linked services',()=>{
 const sheet=grid([[],[],headers,['Test Passenger','5 Jan 2027@1300 hrs.','','','Existing','','Manual note']]);
 const requests=planSheet(sheet,medicalRows(s,'2027'));
 const writes=requests.filter(r=>r.updateCells?.start?.rowIndex===3);
 assert.deepEqual(writes.map(x=>x.updateCells.start.columnIndex),[5]);
 assert.throws(()=>planSheet(grid([['unknown']]),[]));
});
test('sync refuses missing credentials or a shared destination and mocks a private Google sheet write',async()=>{
 const env={FVSB_DRIVE_FOLDER:'test',FVSB_GOOGLE_CLIENT_ID:'test',FVSB_GOOGLE_CLIENT_SECRET:'test',FVSB_GOOGLE_REFRESH_TOKEN:'test'};
 let shared=true,writes=0;
 const mock=async(url,opt)=>{
  let response;
  if(url.includes('oauth2.'))response={access_token:'dummy'};
  else if(url.includes('files?'))response={files:[{id:'test'}]};
  else if(url.includes('files/'))response={shared,ownedByMe:true};
  else if(url.includes(':batchUpdate')){writes++;response={};assert.match(opt.body,/Test Passenger/);}
  else response={sheets:[grid([])]};
  return {ok:true,json:async()=>response};
 };
 assert.equal((await syncMedical(s,['2027'],{},mock)).ok,false);
 assert.equal((await syncMedical(s,['2027'],env,mock)).ok,false);
 assert.equal(writes,0);
 shared=false;
 assert.equal((await syncMedical(s,['2027'],env,mock)).ok,true);
 assert.equal(writes,1);
});
test('Medical access is required to export appointments and see the report',async()=>{
 const {fvsbRoute}=await import('../lib/fvsb-api.mjs');
 const {emptyFvsb}=await import('../lib/fvsb-model.mjs');
 const state=emptyFvsb();
 state.bookings.push(visit);
 state.documents.push({kind:'Medical',label:'restricted',category:'medical',expiry:'2027-03-01'});
 const sql={query:async q=>q.includes('FROM fvsb_grants')?[{role:'coordinator',medical:false,personal:true}]:[{state,revision:'one'}]};
 const call=input=>fvsbRoute({sql,login:'test',grant:{role:'editor'},input});
 const data=await (await call({action:'fvsb.state'})).json();
 assert.deepEqual(data.state.bookings,[]);
 assert.deepEqual(data.state.documents,[]);
 assert.equal((await call({action:'fvsb.command',command:{action:'medical-sync',input:{movementId:'hi'}}})).status,403);
 assert.equal((await call({action:'fvsb.medicalProgram',id:'hi'})).status,403);
});
test('monthly sheet sync routes moved appointments by date, preserving imported dates and IDs',async()=>{
 const {planYear}=await import('../lib/fvsb-medical-drive.mjs');
 const {months,monthHeaders,appointmentCell}=await import('../lib/fvsb-medical-sheet.mjs');
 const tabs=months.map((title,i)=>{
   const tab=grid([[],[],monthHeaders]);
   tab.properties={...tab.properties,title,sheetId:300+i};
   return tab;
 });
 const entries=medicalRows(s,'2027');
 const first=planYear(tabs,2027,entries);
 const put=first[0].updateCells;
 assert.equal(put.start.sheetId,300);
 tabs[0].data[0].rowData.push(put.rows[0]);
 const moved=planYear(tabs,2027,medicalRows({...s,bookings:[{...visit,date:'2027-12-25'}]},'2027'));
 assert.equal(moved[0].updateCells.range.sheetId,300);
 assert.equal(moved[1].updateCells.start.sheetId,311);
 assert.equal(moved[1].updateCells.rows[0].values[1].userEnteredValue.numberValue,appointmentCell('2027-12-25 13:00').userEnteredValue.numberValue);
 tabs[0].data[0].rowData[3]={values:[{formattedValue:'Test Passenger'},appointmentCell('2027-01-05 13:00')]};
 assert.deepEqual(planYear(tabs,2027,entries).map(r=>r.updateCells.start.columnIndex),[4,5,6]);
 assert.throws(()=>planYear(tabs.slice(1),2027,entries));
 assert.equal(planYear([grid([])],2027,entries).filter(r=>r.duplicateSheet).length,11);
});
