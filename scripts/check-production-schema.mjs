import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

// Snapshot of the SQLx ledger, without connection details or customer data.
const ledger = JSON.parse(readFileSync(new URL('./production-schema.json', import.meta.url)));
const dir = new URL('../server/migrations/', import.meta.url);
const files = readdirSync(dir).filter(f => /^\d+_.*\.sql$/.test(f));
const issues = [];
for (const [id, checksum] of Object.entries(ledger.sqlx)) {
  const found = files.filter(f => Number(f.split('_')[0]) === Number(id));
  if (found.length !== 1) {
    issues.push('Missing or duplicate SQLx migration ' + id);
    continue;
  }
  const sql = readFileSync(new URL(found[0], dir));
  if (createHash('sha384').update(sql).digest('hex') !== checksum) {
    issues.push('SQLx checksum mismatch ' + id);
  }
}
for (const {version} of ledger.external) {
  if (!ledger.sqlx[version]) issues.push('Reconcile separately installed migration ' + version + ' before SQLx rollout');
}
if (issues.length) {
  for (const issue of issues) console.error('::error::' + issue);
  process.exitCode = 1;
} else {
  console.log('All recorded migrations match.');
}
