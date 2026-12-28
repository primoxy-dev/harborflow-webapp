import {readFile} from 'node:fs/promises';
import {tryPlanner} from '../lib/fvsb-planner-sheet.mjs';
import {neon} from '@neondatabase/serverless';
import {randomUUID} from 'node:crypto';
import {kantaryClient} from '../lib/fvsb-kantary-google.mjs';
import {medicalClient} from '../lib/fvsb-medical-sync.mjs';
import {months,monthHeaders} from '../lib/fvsb-medical-sheet.mjs';

async function verifyWriter(client){
  // Atomic permission check with no changes to any cells.
  const metadataKey='connection-'+randomUUID();
  const result=await client.write([
    {createDeveloperMetadata:{developerMetadata:{metadataKey,metadataValue:'test',visibility:'PROJECT',location:{spreadsheet:true}}}},
    {deleteDeveloperMetadata:{dataFilter:{developerMetadataLookup:{metadataKey,visibility:'PROJECT'}}}}
  ]);
  if(!result.replies[1].deleteDeveloperMetadata.deletedDeveloperMetadata?.length)throw Error('verification');
}

if(process.env.VERCEL_ENV==='production'&&process.env.FVSB_MEDICAL_SHEETS){
  try{
    const sql=neon(process.env.DATABASE_URL);
    const [existing]=await sql.query("SELECT to_regclass('fvsb_medical_sheet_queue') AS queue");
    if(!existing.queue){
      const years=Object.keys(JSON.parse(process.env.FVSB_MEDICAL_SHEETS).files);
      if(!years.length)throw Error('configuration');
      for(const year of years){
        const client=await medicalClient(year,process.env,fetch,process.env.VERCEL_OIDC_TOKEN);
        const tabs=await client.read(months,'A3:G3');
        if(tabs.length!==12||tabs.some(t=>monthHeaders.some((h,i)=>t.data[0].rowData[0].values[i].formattedValue!==h)))throw Error('template');
        await verifyWriter(client);
      }
      await sql.query(await readFile(new URL('../migrations/011_medical_sheets.sql',import.meta.url),'utf8'));
      console.log('Medical production identity, monthly headers and Sheets edit verified');
    }
  }catch(e){
    console.error('Medical Sheets setup failed',/^(exchange|iam|write|read) \d+$|^(template|configuration|verification)$/.test(e.message)?e.message:e.name);
    process.exitCode=1;
  }
}

if(process.env.VERCEL_ENV==='production'&&process.env.FVSB_KANTARY_SYNC){
  try{
    const sql=neon(process.env.DATABASE_URL);
    const [existing]=await sql.query("SELECT to_regclass('fvsb_kantary_queue') AS queue");
    if(!existing.queue){
      const client=await kantaryClient(process.env,fetch,process.env.VERCEL_OIDC_TOKEN);
      const [tab]=await client.read(['JAN27']);
      if(tab.data[0].rowData[0].values[7].effectiveValue.stringValue!=='Offshore Trip')throw Error('template');
      await verifyWriter(client);
      await sql.query(await readFile(new URL('../migrations/010_kantary.sql',import.meta.url),'utf8'));
      console.log('Kantary production identity and Sheets edit verified');
    }
  }catch(e){
    console.error('Kantary setup failed',/^(exchange|iam|write|read) \d+$|^(template|configuration|verification)$/.test(e.message)?e.message:e.name);
    process.exitCode=1;
  }
}

if(process.env.VERCEL_ENV==='production' && process.env.FVSB_PLANNER_SHEET && !process.exitCode){
  await tryPlanner(neon(process.env.DATABASE_URL),process.env.VERCEL_OIDC_TOKEN);
}
