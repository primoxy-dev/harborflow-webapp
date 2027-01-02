import {createHash,randomUUID} from 'node:crypto';
import {applyFvsb} from './fvsb-model.mjs';
import {sheetsClient} from './fvsb-kantary-google.mjs';

const months='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
const columns=[1,2,3,4,5,6,7,8,9,10,12];
const prefix='HarborFlow Hotel 2027 ';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('base64url').slice(0,20);
const serial=(day,time)=>day?Math.round((Date.parse(day+'T'+(time||'00:00')+':00Z')/86400000+25569)*1440)/1440:'';
function date(n){
  if(typeof n!=='number'||n<35000||n>70000)throw Error('date');
  const iso=new Date(Math.round((n-25569)*1440)*60000).toISOString();
  return [iso.slice(0,10),iso.slice(11,16)];
}
function ledger(state,b){
  const f=state.financial.find(x=>x.bookingId===b.id),d=b.details;
  const crew=(b.members?.length?b.members:[b.movementId]).map(id=>{
    const m=state.movements.find(x=>x.id===id);
    return state.people.find(p=>p.id===m?.personId)?.name;
  }).filter(Boolean).join(', ');
  return [f?.bookingType||d.bookingType||'Crew change',f?.reference||'',serial(f?.documentDate),b.vendor||f?.vendor||'',crew,
    serial(d.checkIn||b.date,d.inTime),serial(d.checkOut,d.outTime),f?.currency||b.currency,
    f?(f.amount-(f.serviceTaxes||0))/100:'',f?(f.serviceTaxes||0)/100:'',f?.status||'Pending'];
}
function money(n){
  if(typeof n!=='number'||n<0||Math.abs(n*100-Math.round(n*100))>1e-6)throw Error('amount');
  return Math.round(n*100);
}
function importRow(state,b,v,web){
  const [bookingType,reference,documentDate,vendor,crew,start,end,currency,fare,tax,status]=v;
  if(crew!==web[4]||!vendor.trim()||!bookingType)throw Error('identity');
  const ctx={actor:'hotel-sheet',now:new Date().toISOString(),id:randomUUID,enforceReview:true};
  const save=(action,input)=>{state=applyFvsb(state,{action,input},ctx).state;};
  const f=state.financial.find(x=>x.bookingId===b.id);
  if([0,3,5,6].some(i=>v[i]!==web[i])||(!f&&currency!==web[7])){
    const [checkIn,inTime]=date(start),[checkOut,outTime]=end===''?['','']:date(end);
    if(!checkIn.startsWith('2027-'))throw Error('year');
    save('booking',{...b,date:b.date===b.details.checkIn?checkIn:b.date,currency:f?b.currency:currency,
      members:b.members.filter(x=>x!==b.movementId),custom:b.shares?.map(x=>x.amount),
      details:{...b.details,bookingType,checkIn,checkOut,inTime:start===web[5]?b.details.inTime:inTime,
        outTime:end===web[6]?b.details.outTime:outTime,dayUse:checkIn===checkOut},vendor});
  }
  if([1,2,8,9,10,...(f?[7]:[])].some(i=>v[i]!==web[i])){
    const serviceTaxes=tax===''?0:money(tax);
    if(!reference.trim()||!Number.isInteger(documentDate))throw Error('incomplete');
    save('financial',{id:f?.id,bookingId:b.id,rotationId:b.rotationId,serviceInvoice:true,bookingType,
      reference,documentDate:date(documentDate)[0],currency,amount:money(fare)+serviceTaxes,serviceTaxes,
      vendor:f?.vendor||vendor,remarks:f?.remarks||'',status});
  }
  return state;
}
const get=c=>c?.userEnteredValue?.numberValue??c?.userEnteredValue?.stringValue??'';
function read(cells){
  return columns.map(i=>{
    const value=get(cells[i]);
    return [3,6,7].includes(i)&&typeof value==='number'?Math.round(value*1440)/1440:value;
  });
}
function put(requests,row,values,note){
  const {sheetId,rowIndex,cells}=row;
  const current=read(cells);
  columns.forEach((columnIndex,i)=>{
    const value=values[i],cell={},fields=[];
    if(value!==current[i]){
      fields.push('userEnteredValue');
      if(value!=='')cell.userEnteredValue=typeof value==='number'?{numberValue:value}:{stringValue:value};
    }
    if(columnIndex===4&&(cells[4]?.note||'')!==note){fields.push('note');cell.note=note;}
    if(fields.length)requests.push({updateCells:{start:{sheetId,rowIndex,columnIndex},rows:[{values:[cell]}],fields:fields.join(',')}});
  });
}
export function planHotels(initial,sheets){
  let state=initial,review=0;
  const requests=[],index=new Map(),free=new Map(),unlinked=[];
  for(const {properties:p,data} of sheets){
    const rows=data[0].rowData,month=months.indexOf(p.title);
    const expected=['Booking type','Document No.','Document Date','Hotel name','Crew name','Check In','Check Out','Currency','Amount','Taxes','Status'];
    if(month<0||columns.some((col,i)=>get(rows[2].values[col]).trim().toLowerCase()!==expected[i].toLowerCase()))throw Error('header');
    const slots=[];free.set(month,slots);
    for(let rowIndex=3;rowIndex<Math.min(503,p.gridProperties.rowCount);rowIndex++){
      const cells=rows[rowIndex]?.values||[],note=cells[4]?.note||'';
      const row={cells,sheetId:p.sheetId,rowIndex,month};
      if(note.startsWith(prefix)){
        const [id,...base]=note.slice(prefix.length).split(' ');
        index.set(id,index.has(id)?null:{...row,base});
      }else if(columns.some(i=>cells[i]?.userEnteredValue||cells[i]?.note))unlinked.push(read(cells));
      else slots.push(row);
    }
  }
  for(const b of initial.bookings){
    if(b.type!=='Hotel'||b.status==='Cancelled'||!(b.details?.checkIn||b.date).startsWith('2027-'))continue;
    try{
      const web=ledger(state,b),key=hash(b.id),row=index.get(key);
      if(!web[4]||!Number.isFinite(web[5])||row===null)throw Error('unmatched');
      let next=state;
      if(row){
        if(row.base.length!==columns.length||columns.some(i=>row.cells[i]?.userEnteredValue?.formulaValue))throw Error('manual');
        const merged=read(row.cells).map((x,i)=>{
          if(hash(x)===row.base[i])return web[i];
          if(hash(web[i])!==row.base[i]&&web[i]!==x)throw Error('conflict');
          return x;
        });
        if(merged.some((x,i)=>x!==web[i]))next=importRow(state,b,merged,web);
      }else if(unlinked.some(v=>v[4]===web[4]&&v[5]===web[5]||web[1]&&v[1]===web[1]))throw Error('manual row');
      const values=ledger(next,next.bookings.find(x=>x.id===b.id));
      const month=Number(date(values[5])[0].slice(5,7))-1;
      const target=row?.month===month?row:free.get(month)?.shift();
      if(!target)throw Error('full');
      if(row&&row!==target)put(requests,row,columns.map(()=>''),'');
      put(requests,target,values,prefix+[key,...values.map(hash)].join(' '));
      state=next;
    }catch{review++;}
  }
  return {state,requests,review};
}

let running,last=0;
export async function syncHotelLedger(sql,commit,force=false){
  const sheet=process.env.FVSB_HOTEL_INVOICE_2027;
  if(!sheet||!process.env.FVSB_KANTARY_SYNC)return;
  while(running){if(!force)return running;await running;}
  if(!force&&Date.now()-last<90000)return;
  last=Date.now();
  running=(async()=>{
    const client=await sheetsClient({...JSON.parse(process.env.FVSB_KANTARY_SYNC),sheet},'FVSB Hotel Invoice 2027');
    const [row]=await sql.query("SELECT revision,state FROM fvsb_workspaces WHERE id='bualuang'");
    if(!row)return;
    const sheets=await client.read(months,'A1:M503');
    const {state,requests,review}=planHotels(row.state,sheets);
    if(review)console.warn('Hotel sheet rows needing review',review);
    if(state!==row.state){
      if(!await commit(sql,{state,previous:row.revision,revision:randomUUID(),actor:'hotel-sheet',action:'hotel.sync',category:'finance',taskEvents:[]}))throw Error('revision');
    }else if(requests.length){
      const [latest]=await sql.query("SELECT revision FROM fvsb_workspaces WHERE id='bualuang'");
      if(latest?.revision!==row.revision)throw Error('revision');
    }
    if(requests.length)await client.write(requests);
  })().catch(e=>{console.warn('Hotel ledger sync pending',/^(read|write|exchange|token) \d+$/.test(e.message)?e.message:'check configuration or retry');}).finally(()=>{running=null;});
  return running;
}
