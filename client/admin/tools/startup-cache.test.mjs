import assert from 'node:assert/strict';
import test from 'node:test';
import { selectStartupAssets } from './startup-cache.mjs';

const urls = ['/index.html', '/main-X.js', '/login-X.js', '/common-X.js', '/polyfills-X.js', '/dashboard-X.js'];
const manifest = {
  assetGroups: [
    { name: 'app', installMode: 'prefetch', urls, patterns: [] },
    { name: 'assets', installMode: 'lazy', urls: ['/logo.svg'] },
  ],
  hashTable: Object.fromEntries(urls.map((url) => [url, 'hash'])),
};
const stats = {
  'main-X.js': { imports: [{ path: 'dashboard-X.js', kind: 'dynamic-import' }] },
  'login-X.js': { entryPoint: 'src/app/features/auth/login.component.ts', imports: [
    { path: './common-X.js', kind: 'import-statement' },
    { path: 'external-icon-package', kind: 'import-statement', external: true },
  ] },
  'common-X.js': { imports: [{ path: './main-X.js', kind: 'import-statement' }] },
  'polyfills-X.js': {},
  'dashboard-X.js': {},
};

test('preserva login, dependências estáticas, hashes e demais grupos; dashboard é sob demanda', () => {
  const result = selectStartupAssets(manifest, stats, 'main-X.js');
  assert.deepEqual(result.assetGroups[0].urls, urls.slice(0, -1));
  assert.deepEqual(result.assetGroups[1].urls, ['/dashboard-X.js']);
  assert.equal(result.assetGroups[1].installMode, 'lazy');
  assert.equal(result.assetGroups[1].updateMode, 'lazy');
  assert.equal(result.assetGroups[2], manifest.assetGroups[1]);
  assert.equal(result.hashTable, manifest.hashTable);
  assert.deepEqual(manifest.assetGroups[0].urls, urls);
});

test('interrompe um build com dependência inicial ausente ou login desconhecido', () => {
  assert.throws(() => selectStartupAssets({ ...manifest, hashTable: {} }, stats, 'main-X.js'), /ausente/);
  assert.throws(() => selectStartupAssets(manifest, { ...stats, 'login-X.js': {} }, 'main-X.js'), /login/);
});
