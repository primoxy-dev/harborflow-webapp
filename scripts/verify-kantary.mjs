import {readFile} from 'node:fs/promises';
import {neon} from '@neondatabase/serverless';
import {randomUUID} from 'node:crypto';
import {kantaryClient} from '../lib/fvsb-kantary-google.mjs';

if(process.env.VERCEL_ENV==='production'&&process.env.FVSB_KANTARY_SYNC){
  try{
    const sql=neon(process.env.DATABASE_URL);
    const [existing]=await sql.query("SELECT to_regclass('fvsb_kantary_queue') AS queue");
    if(!existing.queue){
      const client=await kantaryClient(process.env,fetch,process.env.VERCEL_OIDC_TOKEN);
      const [tab]=await client.read(['JAN27']);
      if(tab.data[0].rowData[0].values[7].effectiveValue.stringValue!=='Offshore Trip')throw Error('template');
      // Verify editor access atomically without changing crew cells or leaving metadata.
      const metadataKey='connection-'+randomUUID();
      const result=await client.write([
        {createDeveloperMetadata:{developerMetadata:{metadataKey,metadataValue:'test',visibility:'PROJECT',location:{spreadsheet:true}}}},
        {deleteDeveloperMetadata:{dataFilter:{developerMetadataLookup:{metadataKey,visibility:'PROJECT'}}}}
      ]);
      if(!result.replies[1].deleteDeveloperMetadata.deletedDeveloperMetadata?.length)throw Error('verification');
      await sql.query(await readFile(new URL('../migrations/010_kantary.sql',import.meta.url),'utf8'));
      console.log('Kantary production identity and Sheets edit verified');
    }
  }catch(e){
    console.error('Kantary setup failed',/^(exchange|iam|write|read) \d+$|^(template|configuration|verification)$/.test(e.message)?e.message:e.name);
    process.exitCode=1;
  }
}
