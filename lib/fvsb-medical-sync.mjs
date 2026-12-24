import {currentRow} from './fvsb-snapshot.mjs';
import {sheetsClient} from './fvsb-kantary-google.mjs';
import {sheetTitle,months} from './fvsb-medical-sheet.mjs';
import {medicalRows} from './fvsb-medical.mjs';
import {planYear} from './fvsb-medical-drive.mjs';

export function medicalClient(year,env=process.env,request=fetch,identity){
  const config=JSON.parse(env.FVSB_MEDICAL_SHEETS);
  const sheet=config.files?.[year];
  if(!/^20\d{2}$/.test(year)||!sheet)throw Error('unconfigured year');
  if(env.FVSB_KANTARY_SYNC){
    const hotel=JSON.parse(env.FVSB_KANTARY_SYNC);
    if(hotel.sheet===sheet||hotel.account===config.account)throw Error('separate medical identity required');
  }
  return sheetsClient({...config,sheet},sheetTitle(year),request,identity);
}

export async function syncYear(state,year,connect=medicalClient){
  const client=await connect(year);
  const tabs=await client.read(months,'A:G');
  if(tabs.length!==12)throw Error('unexpected tabs');
  const requests=planYear(tabs,year,medicalRows(state,year));
  if(requests.length)await client.write(requests);
}

export const pendingMedical={ok:false,message:'กำลังรอซิงก์ตารางนัดตรวจอัตโนมัติ'};
export async function drainMedical(sql,connect=medicalClient){
  const pending=await sql.query('SELECT year FROM fvsb_medical_sheet_queue ORDER BY year');
  let ok=true;
  for(const {year} of pending){
    // A concurrent edit advances revision while leaving the current lease intact.
    for(let pass=0;pass<3;pass++){
      const [job]=await sql.query(`UPDATE fvsb_medical_sheet_queue SET lease_until=now()+interval '60 seconds'
        WHERE year=$1 AND (lease_until IS NULL OR lease_until<now()) RETURNING revision`,[year]);
      if(!job)break;
      try{
        const current=await currentRow(sql,'bualuang');
        if(!current?.state?.bookings)throw Error('workspace unavailable');
        await syncYear(current.state,year,connect);
        const done=await sql.query('DELETE FROM fvsb_medical_sheet_queue WHERE year=$1 AND revision=$2 RETURNING year',[year,job.revision]);
        if(done.length)break;
      }catch{
        ok=false;
        await sql.query('UPDATE fvsb_medical_sheet_queue SET lease_until=NULL WHERE year=$1',[year]);
        break;
      }
      await sql.query('UPDATE fvsb_medical_sheet_queue SET lease_until=NULL WHERE year=$1',[year]);
    }
  }
  return ok&&!(await sql.query('SELECT year FROM fvsb_medical_sheet_queue LIMIT 1')).length?{ok:true}:pendingMedical;
}
