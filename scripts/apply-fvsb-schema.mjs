import { readFile } from 'node:fs/promises';
import { neon } from '@neondatabase/serverless';

async function applyMigration() {
  const url = process.env.DATABASE_URL;
  const key = process.env.HARBORFLOW_FVSB_DOCUMENT_KEY || '';
  if (!url || !/^[A-Za-z0-9+/]{43}=$/.test(key) || Buffer.from(key, 'base64').length !== 32) {
    throw new Error('FVSB requires DATABASE_URL and a 32-byte base64 document key');
  }

  const sql = neon(url);
  const [existing] = await sql.query("SELECT to_regclass('operation_grants') IS NOT NULL AS operations_ready");
  if (!existing?.operations_ready) throw new Error('Apply the HarborFlow Operations schema first');

  const migration = await readFile(new URL('../migrations/008_fvsb_operations.sql', import.meta.url), 'utf8');
  const statements = migration.split(';').map(statement => statement.trim())
    .filter(statement => statement && !['BEGIN', 'COMMIT'].includes(statement));
  await sql.transaction(transaction => [
    transaction.query('SELECT pg_advisory_xact_lock(78462317)'),
    ...statements.map(statement => transaction.query(statement))
  ]);
  console.log('FVSB Operations schema verified');
}

try {
  await applyMigration();
} catch (error) {
  const known = ['FVSB requires DATABASE_URL and a 32-byte base64 document key','Apply the HarborFlow Operations schema first'];
  const detail = known.includes(error.message) ? error.message : 'Check the database role and migration permissions';
  console.error('FVSB migration failed. '+detail);
  process.exitCode = 1;
}
