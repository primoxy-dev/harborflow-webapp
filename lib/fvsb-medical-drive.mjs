import {medicalRows,headers} from './fvsb-medical.mjs';
import {layout,sheetTitle,valuesRow,months,monthHeaders,appointmentCell,cloneMonth} from './fvsb-medical-sheet.mjs';

const prefix='HarborFlow FVSB appointment ';
const drive='https://www.googleapis.com/drive/v3/files';
const sheets='https://sheets.googleapis.com/v4/spreadsheets/';
const clean=name=>String(name||'').trim().replace(/^(mr|mrs|ms)\.?\s+/i,'').replace(/\s+/g,' ').toLowerCase();
function dateKey(value){
 if(typeof value==='number')return new Date(Math.round((value-25569)*86400000)).toISOString().slice(0,10);
 const m=String(value).match(/^(\d{1,2}) ([A-Za-z]{3}) (20\d\d)/);
 if(!m)return String(value).slice(0,10);
 const month='jan feb mar apr may jun jul aug sep oct nov dec'.split(' ').indexOf(m[2].toLowerCase())+1;
 return m[3]+'-'+String(month).padStart(2,'0')+'-'+m[1].padStart(2,'0');
}
export function planSheet(sheet,entries){
 const sheetId=sheet.properties.sheetId;
 const rows=sheet.data?.[0]?.rowData||[];
 const cell=(i,j)=>rows[i]?.values?.[j]?.formattedValue||'';
 if(rows.length&&[headers,monthHeaders].every(h=>h.some((name,j)=>cell(2,j)!==name)))throw Error('Header mismatch');
 const updates=[],seen=new Set(),byId=new Map(entries.map(r=>[r.id,r]));
 let end=Math.max(3,rows.findLastIndex(r=>r.values?.some(c=>c.userEnteredValue||c.formattedValue||c.note))+1);
 const write=(i,entry)=>{
   const row=valuesRow(entry.values);
   row.values[1]=appointmentCell(entry.values[1]);
   row.values[0].note=prefix+entry.id;
   updates.push({updateCells:{start:{sheetId,rowIndex:i,columnIndex:0},rows:[row],fields:'userEnteredValue,note'}});
   updates.push({repeatCell:{range:{sheetId,startRowIndex:i,endRowIndex:i+1,startColumnIndex:1,endColumnIndex:2},cell:{userEnteredFormat:row.values[1].userEnteredFormat},fields:'userEnteredFormat.numberFormat'}});
   updates.push({autoResizeDimensions:{dimensions:{sheetId,dimension:'ROWS',startIndex:i,endIndex:i+1}}});
   seen.add(entry.id);
 };
 for(let i=3;i<rows.length;i++){
   const note=rows[i].values?.[0]?.note||'';
   if(!note.startsWith(prefix))continue;
   const id=note.slice(prefix.length);
   if(seen.has(id))throw Error('Duplicate appointment');
   if(byId.has(id))write(i,byId.get(id));
   else updates.push({updateCells:{range:{sheetId,startRowIndex:i,endRowIndex:i+1,startColumnIndex:0,endColumnIndex:7},fields:'userEnteredValue,note'}});
 }
 for(const e of entries){
   if(seen.has(e.id))continue;
   const same=rows.findIndex((r,i)=>i>=3&&!r.values?.[0]?.note?.startsWith(prefix)&&clean(cell(i,0))===clean(e.values[0])&&dateKey(r.values?.[1]?.userEnteredValue?.numberValue??cell(i,1))===dateKey(e.values[1]));
   if(same>=0){
     // Imported rows are authoritative. Fill only missing service cells.
     for(const j of [4,5,6])if(e.values[j]&&!cell(same,j)&&!rows[same].values?.[j]?.userEnteredValue)
       updates.push({updateCells:{start:{sheetId,rowIndex:same,columnIndex:j},rows:[valuesRow([e.values[j]])],fields:'userEnteredValue'}});
   }else write(end++,e);
 }
 const extra=end-sheet.properties.gridProperties.rowCount;
 if(extra>0)updates.unshift({appendDimension:{sheetId,dimension:'ROWS',length:extra}});
 return updates;
}
export function planYear(tabs,year,entries){
 const setup=[];
 if(tabs.length===1&&!tabs[0].data?.[0]?.rowData?.some(row=>row.values?.some(c=>c.userEnteredValue||c.formattedValue||c.note))){
   const source=tabs[0].properties.sheetId;
   setup.push(...layout(source,year,0,200));
   tabs=months.map((title,i)=>{
     const sheetId=i?source+i:source;
     if(i)setup.push(...cloneMonth(source,sheetId,year,i));
     return {properties:{sheetId,title,gridProperties:tabs[0].properties.gridProperties}};
   });
 }else if(!months.every(title=>tabs.some(t=>t.properties.title===title&&t.data?.[0]?.rowData?.[2]?.values?.length>=7))){
   throw Error('Missing monthly tabs');
 }
 const writes=months.flatMap((title,i)=>planSheet(tabs.find(t=>t.properties.title===title),
   entries.filter(e=>Number(e.values[1].slice(5,7))===i+1)));
 return [...setup,...writes];
}
export function affectedYears(before,after,mid){
 const years=new Set([...before.bookings,...after.bookings].filter(b=>b.type==='Medical'&&b.details?.program&&(!mid||b.movementId===mid)).map(b=>b.date.slice(0,4)));
 return [...years].filter(y=>mid||JSON.stringify(medicalRows(before,y))!==JSON.stringify(medicalRows(after,y)));
}
export async function driveSession(env=process.env,request=fetch){
 const {FVSB_DRIVE_FOLDER:root,FVSB_GOOGLE_CLIENT_ID:client_id,FVSB_GOOGLE_CLIENT_SECRET:client_secret,FVSB_GOOGLE_REFRESH_TOKEN:refresh_token}=env;
 if(!root||!client_id||!client_secret||!refresh_token)return null;
  if(!/^[\w-]+$/.test(root))throw Error();
  const signal=AbortSignal.timeout(14000);
  const token=await request('https://oauth2.googleapis.com/token',{method:'POST',signal,body:new URLSearchParams({client_id,client_secret,refresh_token,grant_type:'refresh_token'})});
  if(!token.ok)throw Error();
  const {access_token}=await token.json();
  if(!access_token)throw Error();
  const call=async(url,body)=>{
    const res=await request(url,{signal,method:body?'POST':'GET',headers:{Authorization:'Bearer '+access_token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    if(!res.ok)throw Error();
    return res.json();
  };
  const verify=async id=>{
    const f=await call(drive+'/'+id+'?fields=shared,ownedByMe,trashed');
    if(f.shared!==false||!f.ownedByMe||f.trashed)throw Error();
  };
  const download=async id=>{
    const res=await request(drive+'/'+encodeURIComponent(id)+'?alt=media',{signal,headers:{Authorization:'Bearer '+access_token}});
    if(!res.ok||Number(res.headers.get('content-length'))>24000000)throw Error();
    const bytes=new Uint8Array(await res.arrayBuffer());
    if(bytes.length>24000000||String.fromCharCode(...bytes.slice(0,5))!=='%PDF-')throw Error();
    return bytes;
  };
  return {root,call,verify,download};
}
export async function syncMedical(state,years,env=process.env,request=fetch){
 if(!years.length)return {ok:false,message:'ยังไม่มีนัดให้ซิงค์'};
 try{
  const session=await driveSession(env,request);
  if(!session)return {ok:false,message:'ยังไม่ได้ตั้งค่าสิทธิ์ Google Drive ของ HarborFlow'};
  const {root,call,verify}=session;
  await verify(root);
  const locate=async(parent,name,type)=>{
    const mimeType='application/vnd.google-apps.'+type;
    const q="'"+parent+"' in parents and trashed=false and name='"+name+"' and mimeType='"+mimeType+"'";
    const list=await call(drive+'?'+new URLSearchParams({q,fields:'nextPageToken,files(id)'}));
    if(list.nextPageToken||list.files.length>1)throw Error();
    const file=list.files[0]||await call(drive,{name,mimeType,parents:[parent]});
    await verify(file.id);
    return file.id;
  };
  for(const year of years){
    if(!/^20\d\d$/.test(year))throw Error();
    const folder=await locate(root,year,'folder');
    const id=await locate(folder,sheetTitle(year),'spreadsheet');
    const url=sheets+id;
    const doc=await call(url+'?fields=sheets(properties(sheetId,title,gridProperties(rowCount)),data(rowData(values(formattedValue,userEnteredValue,note))))');
    const requests=planYear(doc.sheets,year,medicalRows(state,year));
    if(requests.length)await call(url+':batchUpdate',{requests});
  }
  return {ok:true};
 }catch{return {ok:false,message:'ซิงก์ Google Sheets ไม่สำเร็จ กรุณาตรวจสิทธิ์ Drive และหัวตาราง'};}
}
