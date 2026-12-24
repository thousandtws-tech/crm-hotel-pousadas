import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual as equal } from 'node:util';

const dir = new URL('../server/migrations/', import.meta.url);
const read = name => readFileSync(new URL(name, dir), 'utf8');
const manifest = JSON.parse(read('production-schema.json'));
const local = {};
for (const name of readdirSync(dir).filter(n => n.endsWith('.sql'))) {
  const version = Number(name.split('_')[0]);
  if (!Number.isInteger(version) || local[version]) throw Error('Invalid or duplicate migration ' + name);
  local[version] = createHash('sha384').update(read(name)).digest('hex');
}
if (!equal(local, manifest.local) || !equal(manifest.extensions, {200:local[200],201:local[201],202:local[202]}))
  throw Error('Migration files changed. Review both deployment histories.');
console.log('Local SQL files verified:', Object.keys(local).length);
const mode = process.argv[2];
if (mode && !['--check-db','--apply-200','--apply-202'].includes(mode)) throw Error('Unknown mode');
if (mode) {
  const {default: pg} = await import('pg');
  const url = new URL(process.env.DATABASE_URL_UNPOOLED);
  if (!url.hostname.endsWith('.neon.tech') || url.hostname !== process.env.EXPECTED_NEON_HOST)
    throw Error('Unexpected Neon endpoint');
  url.searchParams.set('sslmode','verify-full');
  const c = new pg.Client({connectionString:url.href});
  await c.connect();
  try {
    const query = async (sql,args) => (await c.query(sql,args)).rows[0];
    await c.query(mode !== '--check-db' ? 'BEGIN' : 'BEGIN READ ONLY');
    await c.query("SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='15s'");
    const expected = structuredClone(manifest);
    if (mode !== '--check-db') {
      await c.query('LOCK TABLE public._sqlx_migrations IN SHARE MODE');
      await c.query('LOCK TABLE public.infinitepay_schema_history IN SHARE ROW EXCLUSIVE MODE');
      const {history,clean} = await query("SELECT jsonb_object_agg(version::text,encode(checksum,'hex')) history, bool_and(success) clean FROM public._sqlx_migrations");
      if (!clean || !equal(history,manifest.sqlx)) throw Error('Unexpected SQLx history');
      const {extensions} = await query("SELECT jsonb_object_agg(version::text,checksum) extensions FROM public.infinitepay_schema_history");
      if (mode === '--apply-202' && equal(extensions, {200:local[200],201:local[201]})) {
        await c.query(read('0202_infinitepay_chave.sql'));
        await c.query('INSERT INTO public.infinitepay_schema_history(version,checksum) VALUES(202,$1)',[local[202]]);
      } else if (mode === '--apply-200' && equal(extensions, {201:local[201]})) {
        await c.query(read('0200_cliente_provisorio_recepcao.sql'));
        await c.query('INSERT INTO public.infinitepay_schema_history(version,checksum) VALUES(200,$1)',[local[200]]);
        delete expected.extensions[202];
      } else if (!equal(extensions,manifest.extensions)) throw Error('Unexpected extension history');
    }
    const row = await query(read('../crates/infrastructure/src/persistence/verify-neon.sql'),[expected]);
    if (Object.values(row)[0] !== true) throw Error('Neon schema mismatch');
    await c.query('COMMIT');
    console.log('Verified SQLx history, extensions and schema');
  } catch (error) {
    await c.query('ROLLBACK');
    throw error;
  } finally { await c.end(); }
}
