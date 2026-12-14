import { readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { selectStartupAssets } from './startup-cache.mjs';

const dir = process.argv[2] ?? 'dist/admin/browser';
const statsPath = process.argv[3];
const index = await readFile(join(dir, 'index.html'), 'utf8');
const main = [...index.matchAll(/<script\b[^>]*\bsrc=["'](?:\.\/)?(main-[a-z0-9_-]+\.js)["']/gi)];
if (main.length !== 1) throw new Error('Bundle principal com hash não encontrado em index.html');
const bundle = main[0][1];
await readFile(join(dir, bundle));
const hash = process.env.RAILWAY_GIT_COMMIT_SHA || process.env.GITHUB_SHA || process.env.BUILD_COMMIT_SHA;
const marker = {
  bundle,
  version: /^[a-f0-9]{7,64}$/i.test(hash ?? '') ? hash.slice(0, 12) : undefined,
  builtAt: new Date().toISOString(),
  summary: process.env.APP_RELEASE_SUMMARY?.trim().slice(0, 160) || undefined,
};
// A marca de cada aba viaja no próprio índice versionado, não em uma consulta à versão mais nova.
const tag = '<meta name="app-release-built-at" content="' + marker.builtAt + '">';
if (!/<\/head>/i.test(index)) throw new Error('Index sem fechamento de head');
const versionedIndex = index.replace(/<meta name="app-release-built-at" content="[^"]*">\r?\n?/i, '')
  .replace(/<\/head>/i, tag + '\n</head>');
async function writeText(name, content) {
  const file = join(dir, name);
  const tmp = file + '.build-tmp';
  await writeFile(tmp, content, 'utf8');
  await rename(tmp, file);
}
const writeJson = (name, object) => writeText(name, JSON.stringify(object) + '\n');
const ngsw = await readFile(join(dir, 'ngsw.json'), 'utf8').catch((error) => {
  if (error.code === 'ENOENT') return null;
  throw error;
});
if (!ngsw && statsPath) throw new Error('Manifesto Angular ausente no build online');
if (ngsw) {
  const originalManifest = JSON.parse(ngsw);
  const manifest = statsPath
    ? selectStartupAssets(originalManifest, JSON.parse(await readFile(statsPath, 'utf8')).outputs, bundle)
    : originalManifest;
  if (typeof manifest.hashTable?.['/' + bundle] !== 'string') {
    throw new Error('Manifesto Angular não corresponde ao bundle principal');
  }
  if (typeof manifest.hashTable?.['/index.html'] !== 'string') throw new Error('Index ausente do manifesto Angular');
  manifest.hashTable['/index.html'] = createHash('sha1').update(versionedIndex, 'utf8').digest('hex');
  await writeJson('ngsw.json', { ...manifest, appData: { ...manifest.appData, ...marker } });
}
await writeText('index.html', versionedIndex);
await writeJson('release-version.json', marker);
console.log('Marcador de versão gerado para ' + bundle);
