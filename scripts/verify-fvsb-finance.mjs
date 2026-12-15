import {readFile} from 'node:fs/promises';
import {neon} from '@neondatabase/serverless';

// No preview build may run migrations against the shared Operations database.
if (process.env.VERCEL_ENV === 'production') {
  try {
    const sql = neon(process.env.DATABASE_URL);
    const migration = await readFile(new URL('../migrations/009_fvsb_finance.sql',import.meta.url),'utf8');
    const ddl = migration.split(';').map(s=>s.trim()).filter(s=>s.startsWith('ALTER TABLE'));
    const check = "SELECT pg_get_constraintdef(oid) AS rule FROM pg_constraint WHERE conrelid='fvsb_grants'::regclass AND conname='fvsb_grants_role_check'";
    const [current] = await sql.query(check);
    if (!current?.rule?.includes("'finance'")) {
      const roles = current?.rule?.match(/'[^']*'/g);
      if (ddl.length!==2 || roles?.sort().join(',')!=="'coordinator','viewer'") throw Error('Unexpected FVSB schema');
      await sql.transaction(tx=>[
        tx.query("SET LOCAL lock_timeout = '4s'"),
        tx.query('SELECT pg_advisory_xact_lock(78462317)'),
        ...ddl.map(statement=>tx.query(statement))
      ]);
    }
    const [verified] = await sql.query(check);
    if (!verified?.rule?.includes("'finance'")) throw Error('FVSB role unavailable');
    console.log('FVSB 009 finance constraint verified');
  } catch {
    console.error('FVSB role verification failed. Check the database connection, schema and migration permissions.');
    process.exitCode=1;
  }
}
